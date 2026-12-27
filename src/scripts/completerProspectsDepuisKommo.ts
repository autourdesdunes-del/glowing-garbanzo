/**
 * Complète téléphone et id de contact Kommo sur les cartes prospect, à
 * partir des payloads déjà reçus et stockés dans kommo_webhook_events.
 *
 * Pourquoi : le webhook Salesbot reçoit à chaque message le contact
 * complet du lead (main_contact.id, all_phones), mais ne s'en sert qu'à
 * la création de la fiche. Une carte créée avant que le contact soit
 * renseigné côté Kommo reste donc sans numéro — et sans numéro, aucun
 * rapprochement avec le dossier confirmé n'est possible (vécu avec
 * Marine GONON, lead 24804110).
 *
 * Ne remplit QUE des champs vides, n'écrase jamais rien.
 *
 *   npx tsx src/scripts/completerProspectsDepuisKommo.ts          # simulation
 *   npx tsx src/scripts/completerProspectsDepuisKommo.ts --go     # applique
 */
import { readFileSync } from "node:fs";
import { normPhone } from "@/lib/duplicates";
import { estCoteProspect } from "@/lib/doublonsKommo";

const env = Object.fromEntries(
  readFileSync(".env.local", "utf8")
    .split("\n")
    .filter((l) => l.includes("=") && !l.startsWith("#"))
    .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim()])
);
const URL_BASE = env.NEXT_PUBLIC_SUPABASE_URL;
const CLE = env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_ROLE;
const ENTETES = { apikey: CLE, Authorization: `Bearer ${CLE}`, "Content-Type": "application/json" ,
  // Rend les écritures de ce script identifiables dans le journal
  // d'activité : sans cet en-tête, elles arrivent sans auteur et se
  // confondent avec le travail de l'équipe (migration 0241).
  "X-CRM-Acteur": "script@autourdesdunes",
};

async function lireTout<T>(chemin: string): Promise<T[]> {
  const out: T[] = [];
  for (let offset = 0; ; offset += 1000) {
    const r = await fetch(`${URL_BASE}/rest/v1/${chemin}&offset=${offset}&limit=1000`, { headers: ENTETES });
    const j = await r.json();
    if (!Array.isArray(j)) throw new Error(JSON.stringify(j));
    out.push(...j);
    if (j.length < 1000) return out;
  }
}

// Un seul passage sur kommo_webhook_events, avec un select qui ne
// ramène que les trois chemins JSON utiles : les payloads complets font
// plusieurs Ko pièce et la table en compte près de 12 000.
const SELECT_EVT =
  "lead:payload->>lead_id,phones:payload->additional_data->main_contact_phones,mc:payload->additional_data->main_contact,cs:payload->additional_data->contacts";

type Contact = { id?: number; name?: string; all_phones?: { simple_value?: string } };
type LigneEvt = {
  lead: string | null;
  phones: { simple_value?: string } | null;
  mc: Contact | null;
  cs: Contact[] | null;
};

function meilleurContact(e: LigneEvt): { telephone: string; contactId: number | null } {
  const contacts = [e.mc, ...(e.cs || [])].filter(Boolean) as Contact[];
  const telephone =
    e.phones?.simple_value ||
    contacts.map((c) => c.all_phones?.simple_value).find((t) => t && normPhone(t).length >= 6) ||
    "";
  return { telephone: telephone || "", contactId: contacts.find((c) => c.id)?.id ?? null };
}

async function main() {
  const go = process.argv.includes("--go");
  const prospects = await lireTout<{
    id: string;
    nom: string;
    statut: string;
    telephone: string | null;
    kommo_lead_id: number | null;
    kommo_contact_id: number | null;
  }>(
    "clients?select=id,nom,statut,telephone,kommo_lead_id,kommo_contact_id&kommo_lead_id=not.is.null&order=created_at.asc"
  );
  const aCompleter = prospects.filter((p) => estCoteProspect(p) && (!p.telephone || !p.kommo_contact_id));
  console.log(`${aCompleter.length} cartes prospect sans téléphone ou sans contact Kommo.`);
  if (aCompleter.length === 0) return;

  const evts = await lireTout<LigneEvt>(
    `kommo_webhook_events?select=${encodeURIComponent(SELECT_EVT)}&event_type=eq.prospect_message&order=created_at.desc`
  );
  const parLead = new Map<string, { telephone: string; contactId: number | null }>();
  for (const e of evts) {
    if (!e.lead) continue;
    const vu = parLead.get(e.lead) || { telephone: "", contactId: null };
    const trouve = meilleurContact(e);
    if (!vu.telephone && trouve.telephone) vu.telephone = trouve.telephone;
    if (!vu.contactId && trouve.contactId) vu.contactId = trouve.contactId;
    parLead.set(e.lead, vu);
  }
  console.log(`${evts.length} événements relus, ${parLead.size} leads connus.`);

  let trouves = 0;
  for (const p of aCompleter) {
    const info = parLead.get(String(p.kommo_lead_id));
    if (!info) continue;
    const patch: Record<string, unknown> = {};
    if (!p.telephone && info.telephone) patch.telephone = info.telephone;
    if (!p.kommo_contact_id && info.contactId) patch.kommo_contact_id = info.contactId;
    if (Object.keys(patch).length === 0) continue;
    trouves++;
    console.log(`  « ${p.nom} » (lead ${p.kommo_lead_id}) ← ${JSON.stringify(patch)}`);
    if (!go) continue;
    const r = await fetch(`${URL_BASE}/rest/v1/clients?id=eq.${p.id}`, {
      method: "PATCH",
      headers: ENTETES,
      body: JSON.stringify(patch),
    });
    // Le contact Kommo porte un index unique (migration 0027) : s'il est
    // déjà sur une autre fiche, on garde au moins le téléphone plutôt que
    // de perdre les deux.
    if (!r.ok && patch.kommo_contact_id) {
      delete patch.kommo_contact_id;
      if (Object.keys(patch).length) {
        await fetch(`${URL_BASE}/rest/v1/clients?id=eq.${p.id}`, {
          method: "PATCH",
          headers: ENTETES,
          body: JSON.stringify(patch),
        });
      }
    }
  }
  console.log(`\n${trouves} fiches complétables.${go ? " Appliqué." : " Simulation — relancer avec --go."}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
