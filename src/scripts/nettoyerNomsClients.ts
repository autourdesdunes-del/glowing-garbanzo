/**
 * Nettoie les noms de fiches : point final parasite, espaces en trop.
 *
 *   npx tsx src/scripts/nettoyerNomsClients.ts        # simulation
 *   npx tsx src/scripts/nettoyerNomsClients.ts --go   # applique
 *
 * Exceptions demandées par Mélanie (2026-12-26) :
 * - une fiche nommée seulement "." ou "…." prend le nom de son contact
 *   Kommo s'il existe, sinon "À renommer" — la vider la laisserait sans
 *   nom du tout ;
 * - "C." et "❌Jessica SAINT-PÉ. ❌ ANNULE" ne sont pas touchées, elle
 *   les reprend à la main.
 */
import { readFileSync } from "node:fs";
import { cleanKommoName } from "@/lib/kommoWebhook";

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

// Laissées à Mélanie, mot pour mot.
const INTOUCHABLES = ["C.", " ❌Jessica SAINT-PÉ. ❌ ANNULE"];

// Un nom qui n'est QUE de la ponctuation : il n'y a rien à nettoyer, il
// faut le remplacer.
const VIDE_DE_SENS = /^[.…\s]+$/;

type Fiche = { id: string; nom: string; kommo_lead_id: number | null };

export function nomNettoye(nom: string): string {
  return nom.trim().replace(/\s*\.\s*$/, "").trim();
}

async function main() {
  const go = process.argv.includes("--go");
  const fiches = await lireTout<Fiche>("clients?select=id,nom,kommo_lead_id&order=nom.asc");

  // Nom du contact Kommo relu dans les payloads déjà reçus — aucun appel
  // à l'API, et c'est le seul nom disponible pour les fiches "." .
  const sel = "lead:payload->>lead_id,nom:payload->additional_data->main_contact->>name";
  const evts = await lireTout<{ lead: string | null; nom: string | null }>(
    `kommo_webhook_events?select=${encodeURIComponent(sel)}&event_type=eq.prospect_message&order=created_at.desc`
  );
  const nomParLead = new Map<string, string>();
  for (const e of evts) {
    if (e.lead && e.nom && !nomParLead.has(e.lead)) nomParLead.set(e.lead, e.nom);
  }

  let modifiees = 0;
  for (const f of fiches) {
    const nom = f.nom || "";
    if (INTOUCHABLES.includes(nom)) {
      console.log(`  (laissée) « ${nom} »`);
      continue;
    }
    let cible: string;
    if (VIDE_DE_SENS.test(nom)) {
      const duKommo = cleanKommoName(nomParLead.get(String(f.kommo_lead_id)) || "");
      cible = duKommo && !VIDE_DE_SENS.test(duKommo) ? duKommo : "À renommer";
    } else {
      cible = nomNettoye(nom);
      if (!cible) continue;
    }
    if (cible === nom) continue;
    modifiees++;
    console.log(`  « ${nom} »  →  « ${cible} »`);
    if (!go) continue;
    await fetch(`${URL_BASE}/rest/v1/clients?id=eq.${f.id}`, {
      method: "PATCH",
      headers: ENTETES,
      body: JSON.stringify({ nom: cible }),
    });
  }
  console.log(`\n${modifiees} fiches à renommer.${go ? " Appliqué." : " Simulation — relancer avec --go."}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
