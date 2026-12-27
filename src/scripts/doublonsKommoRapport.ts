/**
 * Rapport des doublons carte prospect ↔ dossier client confirmé.
 *
 * LECTURE SEULE par défaut : il n'écrit rien tant qu'on ne passe pas
 * --fusionner, et --fusionner ne traite QUE le groupe "fusion sûre".
 *
 *   npx tsx src/scripts/doublonsKommoRapport.ts            # le rapport
 *   npx tsx src/scripts/doublonsKommoRapport.ts --json     # idem, en JSON
 *   npx tsx src/scripts/doublonsKommoRapport.ts --fusionner # après accord
 */
import { readFileSync } from "node:fs";
import {
  COLONNES_DOUBLON,
  classerProspect,
  estCoteProspect,
  estConfirme,
  fenetreSejour,
  type FicheDoublon,
  type VerdictDoublon,
} from "@/lib/doublonsKommo";
import { COLONNES_FUSION, planifierFusion, type FicheFusion } from "@/lib/fusionProspect";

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

// PostgREST plafonne à 1000 lignes par requête et la table clients a
// dépassé ce seuil depuis longtemps (voir lib/supabase/fetchAll.ts) — sans
// pagination, le rapport ne verrait qu'une partie des fiches et
// conclurait "aucun doublon" sur des dossiers qu'il n'a jamais lus.
async function lireTout<T>(chemin: string): Promise<T[]> {
  const out: T[] = [];
  for (let offset = 0; ; offset += 1000) {
    const r = await fetch(`${URL_BASE}/rest/v1/${chemin}&offset=${offset}&limit=1000`, {
      headers: ENTETES,
    });
    const j = await r.json();
    if (!Array.isArray(j)) throw new Error(JSON.stringify(j));
    out.push(...j);
    if (j.length < 1000) return out;
  }
}

const dates = (f: FicheDoublon) => {
  const w = fenetreSejour(f);
  return w ? `${w.debut} → ${w.fin}` : "pas de dates";
};
const tel = (f: FicheDoublon) =>
  [f.telephone, f.telephone_2].filter(Boolean).join(" / ") || "—";

export type LigneRapport = { prospect: FicheDoublon; verdict: VerdictDoublon };

export async function construireRapport() {
  const fiches = await lireTout<FicheDoublon>(`clients?select=${encodeURIComponent(COLONNES_DOUBLON)}&order=created_at.asc`);
  const confirmes = fiches.filter(estConfirme);
  const prospects = fiches.filter(estCoteProspect);

  // Une carte prospect ne devrait porter ni activité ni paiement ; si
  // c'est le cas, on ne la fusionne jamais automatiquement.
  const resas = await lireTout<{ client_id: string }>("reservations?select=client_id&order=id.asc");
  const avecResa = new Set(resas.map((r) => r.client_id));

  const sures: LigneRapport[] = [];
  const aVerifier: LigneRapport[] = [];
  for (const p of prospects) {
    const verdict = classerProspect(p, confirmes, { aDesReservations: avecResa.has(p.id) });
    if (verdict.action === "fusion_sure") sures.push({ prospect: p, verdict });
    else if (verdict.action === "a_verifier") aVerifier.push({ prospect: p, verdict });
  }
  return { fiches, confirmes, prospects, sures, aVerifier };
}

function imprimer(titre: string, lignes: LigneRapport[]) {
  console.log(`\n${"=".repeat(72)}\n${titre} — ${lignes.length}\n${"=".repeat(72)}`);
  for (const { prospect: p, verdict: v } of lignes) {
    const c = v.cible!;
    console.log(
      `\n• « ${p.nom} »  [${p.statut}]  ${tel(p)}  lead ${p.kommo_lead_id ?? "—"}  ${dates(p)}  créé ${p.created_at.slice(0, 10)}`
    );
    console.log(
      `  → « ${c.nom} »  [${c.statut}]  ${tel(c)}  lead ${c.kommo_lead_id ?? "AUCUN"}  ${dates(c)}  créé ${c.created_at.slice(0, 10)}`
    );
    console.log(`  rapproché par : ${v.raisons.join(", ")}${v.motif ? ` — ${v.motif}` : ""}`);
    if (v.autresCandidats.length) {
      console.log(`  autres dossiers correspondants : ${v.autresCandidats.map((a) => `« ${a.nom} » (${dates(a)})`).join(" | ")}`);
    }
  }
}

// Historique rattaché à la carte prospect : rien ne doit rester orphelin
// sur une fiche archivée. Mêmes tables que fusionnerClients (AppShell).
// Les réservations et paiements n'y figurent pas par hasard : une carte
// prospect qui en porte n'entre jamais dans le groupe "fusion sûre".
const TABLES_HISTORIQUE = [
  "kommo_reponses_employe",
  "remarques_employe",
  "activity_log",
  "client_hotels",
] as const;

async function rest(chemin: string, init: RequestInit) {
  const r = await fetch(`${URL_BASE}/rest/v1/${chemin}`, { ...init, headers: ENTETES });
  if (!r.ok) throw new Error(`${init.method} ${chemin} → ${r.status} ${await r.text()}`);
  return r;
}

async function lireUne(id: string): Promise<FicheFusion> {
  const r = await fetch(
    `${URL_BASE}/rest/v1/clients?select=${encodeURIComponent(COLONNES_FUSION)}&id=eq.${id}`,
    { headers: ENTETES }
  );
  const j = await r.json();
  if (!Array.isArray(j) || !j[0]) throw new Error(`fiche ${id} introuvable`);
  return j[0] as FicheFusion;
}

async function fusionner(prospectId: string, clientId: string) {
  const prospect = await lireUne(prospectId);
  const client = await lireUne(clientId);
  const plan = planifierFusion(prospect, client, {
    auteur: "le nettoyage automatique",
    dateStr: new Date().toLocaleDateString("fr-FR"),
  });

  for (const table of TABLES_HISTORIQUE) {
    await rest(`${table}?client_id=eq.${prospectId}`, {
      method: "PATCH",
      body: JSON.stringify({ client_id: clientId }),
    });
  }

  // Le prospect relâche d'abord lead/contact (index unique), le dossier
  // confirmé les reprend ensuite.
  await rest(`clients?id=eq.${prospectId}`, { method: "PATCH", body: JSON.stringify(plan.patchProspect) });
  await rest(`clients?id=eq.${clientId}`, { method: "PATCH", body: JSON.stringify(plan.patchClient) });
  await rest("fusions_doublons", {
    method: "POST",
    body: JSON.stringify({
      prospect_id: prospectId,
      client_id: clientId,
      champs_copies: plan.champsCopies,
      prospect_avant: plan.prospectAvant,
      origine: "script",
      auteur: "nettoyage automatique",
    }),
  });
}

async function main() {
  const args = process.argv.slice(2);
  const { confirmes, prospects, sures, aVerifier } = await construireRapport();

  if (args.includes("--json")) {
    console.log(JSON.stringify({ sures, aVerifier }, null, 1));
    return;
  }

  console.log(`${prospects.length} cartes prospect, ${confirmes.length} dossiers confirmés.`);
  imprimer("FUSION AUTOMATIQUE SÛRE", sures);
  imprimer("DOUBLON POSSIBLE — À VÉRIFIER À LA MAIN", aVerifier);
  console.log(
    `\nIgnorés (aucun dossier confirmé ne correspond) : ${prospects.length - sures.length - aVerifier.length}`
  );

  if (!args.includes("--fusionner")) {
    console.log("\nAucune écriture. Relancer avec --fusionner pour traiter le groupe « fusion sûre ».");
    return;
  }

  // --leads 123,456 : ne traite que ces leads-là. Sert à valider la
  // fusion sur quelques cas avant de lancer le reste (demande de
  // Mélanie : d'abord 5 dossiers, vérifiés dans le CRM).
  const argLeads = args.find((a) => a.startsWith("--leads="));
  const filtreLeads = argLeads
    ? new Set(argLeads.slice("--leads=".length).split(",").map((v) => v.trim()))
    : null;
  const aFusionner = filtreLeads
    ? sures.filter((l) => filtreLeads.has(String(l.prospect.kommo_lead_id)))
    : sures;
  if (filtreLeads && aFusionner.length !== filtreLeads.size) {
    console.log(
      `\n⚠ ${filtreLeads.size} leads demandés, ${aFusionner.length} retrouvés dans le groupe sûr — rien n'est fusionné.`
    );
    return;
  }

  console.log(`\nFusion de ${aFusionner.length} cartes prospect…`);
  let ok = 0;
  for (const { prospect, verdict } of aFusionner) {
    try {
      await fusionner(prospect.id, verdict.cible!.id);
      ok++;
    } catch (e) {
      console.log(`  ✗ « ${prospect.nom} » : ${e instanceof Error ? e.message : e}`);
    }
  }
  console.log(`${ok}/${aFusionner.length} fusionnées. Journal dans la table fusions_doublons.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
