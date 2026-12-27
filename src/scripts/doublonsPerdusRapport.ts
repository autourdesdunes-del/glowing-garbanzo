/**
 * Rapport des fiches « Client perdu » qui correspondent à un dossier
 * client confirmé.
 *
 * Même règle de rapprochement que pour les cartes prospect
 * (lib/doublonsKommo.ts), appliquée à un autre statut : c'est une
 * extension validée séparément, pas un élargissement silencieux.
 *
 *   npx tsx src/scripts/doublonsPerdusRapport.ts             # le rapport
 *   npx tsx src/scripts/doublonsPerdusRapport.ts --fusionner # après accord
 */
import { readFileSync, writeFileSync } from "node:fs";
import {
  classerPerdus,
  COLONNES_DOUBLON,
  fenetreSejour,
  type FicheDoublon,
} from "@/lib/doublonsKommo";
import { COLONNES_FUSION, planifierFusion, type FicheFusion } from "@/lib/fusionProspect";

const env = Object.fromEntries(
  readFileSync(".env.local", "utf8")
    .split("\n")
    .filter((l) => l.includes("=") && !l.startsWith("#"))
    .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim()])
);
const URL_BASE = env.NEXT_PUBLIC_SUPABASE_URL;
const CLE = env.SUPABASE_SERVICE_ROLE_KEY;
const H = { apikey: CLE, Authorization: `Bearer ${CLE}`, "Content-Type": "application/json" ,
  // Rend les écritures de ce script identifiables dans le journal
  // d'activité : sans cet en-tête, elles arrivent sans auteur et se
  // confondent avec le travail de l'équipe (migration 0241).
  "X-CRM-Acteur": "script@autourdesdunes",
};

async function lireTout<T>(chemin: string): Promise<T[]> {
  const out: T[] = [];
  for (let offset = 0; ; offset += 1000) {
    const r = await fetch(`${URL_BASE}/rest/v1/${chemin}&offset=${offset}&limit=1000`, { headers: H });
    const j = await r.json();
    if (!Array.isArray(j)) throw new Error(JSON.stringify(j));
    out.push(...j);
    if (j.length < 1000) return out;
  }
}

const dates = (f: FicheDoublon) => {
  const w = fenetreSejour(f);
  if (!w) return "pas de dates";
  return w.debut === w.fin ? w.debut : `${w.debut} → ${w.fin}`;
};
const tel = (f: FicheDoublon) => [f.telephone, f.telephone_2].filter(Boolean).join(" / ") || "—";

const TABLES_HISTORIQUE = ["kommo_reponses_employe", "remarques_employe", "activity_log", "client_hotels"];

// Le dossier de groupe de Véronique MAGNAN reste strictement en l'état :
// il ne doit pas hériter des dates ni de la composition d'une fiche
// individuelle (demande de Mélanie, 2026-12-26). Seul le lien Kommo et
// le fil de conversation remontent.
const CHAMPS_SEJOUR = [
  "date_debut",
  "date_fin",
  "adultes",
  "enfants",
  "bebes",
  "ages_enfants",
  "ages_bebes",
  "ages_ados",
  "hotel",
  "chambre",
] as const;
const EXCLUSIONS_PAR_DOSSIER: Record<string, readonly string[]> = {
  "Véronique  MAGNAN (groupe Vincent XIMENEZ)": CHAMPS_SEJOUR,
};

async function fusionner(srcId: string, dstId: string, nomDossier = "") {
  const lire = async (id: string) =>
    (await (
      await fetch(`${URL_BASE}/rest/v1/clients?select=${encodeURIComponent(COLONNES_FUSION)}&id=eq.${id}`, {
        headers: H,
      })
    ).json())[0] as FicheFusion;
  const plan = planifierFusion(await lire(srcId), await lire(dstId), {
    auteur: "le nettoyage des fiches perdues",
    dateStr: new Date().toLocaleDateString("fr-FR"),
    champsExclus: EXCLUSIONS_PAR_DOSSIER[nomDossier],
  });
  for (const t of TABLES_HISTORIQUE) {
    await fetch(`${URL_BASE}/rest/v1/${t}?client_id=eq.${srcId}`, {
      method: "PATCH",
      headers: H,
      body: JSON.stringify({ client_id: dstId }),
    });
  }
  // La fiche perdue relâche lead/contact avant que le dossier les reprenne.
  await fetch(`${URL_BASE}/rest/v1/clients?id=eq.${srcId}`, {
    method: "PATCH",
    headers: H,
    body: JSON.stringify(plan.patchProspect),
  });
  await fetch(`${URL_BASE}/rest/v1/clients?id=eq.${dstId}`, {
    method: "PATCH",
    headers: H,
    body: JSON.stringify(plan.patchClient),
  });
  await fetch(`${URL_BASE}/rest/v1/fusions_doublons`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({
      prospect_id: srcId,
      client_id: dstId,
      champs_copies: plan.champsCopies,
      prospect_avant: plan.prospectAvant,
      origine: "script-perdus",
      auteur: "nettoyage fiches perdues",
    }),
  });
}

async function main() {
  const fiches = await lireTout<FicheDoublon>(
    `clients?select=${encodeURIComponent(COLONNES_DOUBLON)}&order=created_at.asc`
  );
  // Une fiche perdue qui porte une réservation n'est jamais fusionnée
  // automatiquement : son historique commercial doit être repris à la main.
  const resas = await lireTout<{ client_id: string }>("reservations?select=client_id&order=id.asc");
  const avecResa = new Set(resas.map((r) => r.client_id));

  const lignes = classerPerdus(fiches, avecResa);
  const sures = lignes.filter((l) => l.verdict.action === "fusion_sure");
  const aVerifier = lignes.filter((l) => l.verdict.action === "a_verifier");

  const perdues = fiches.filter((f) => f.statut === "Client perdu").length;
  console.log(`${perdues} fiches « Client perdu » en base.\n`);

  for (const [titre, liste] of [
    ["FUSION SÛRE", sures],
    ["À VÉRIFIER À LA MAIN", aVerifier],
  ] as const) {
    console.log(`${"=".repeat(70)}\n${titre} — ${liste.length}\n${"=".repeat(70)}`);
    for (const { fiche: f, verdict: v } of liste) {
      const c = v.cible!;
      console.log(`\n• « ${f.nom} »  ${tel(f)}  ${dates(f)}  créée ${f.created_at.slice(0, 10)}  lead ${f.kommo_lead_id ?? "—"}`);
      console.log(`  → « ${c.nom} »  ${tel(c)}  ${dates(c)}  créé ${c.created_at.slice(0, 10)}  lead ${c.kommo_lead_id ?? "AUCUN"}`);
      console.log(`  ${v.raisons.join(", ")} — ${v.motif}`);
    }
    console.log("");
  }

  const esc = (s: unknown) => `"${String(s ?? "").replace(/"/g, '""')}"`;
  writeFileSync(
    "/Users/melaniemartin/Desktop/doublons-clients-perdus.csv",
    "﻿" +
      ["Groupe;Fiche perdue;Tél. perdue;Dates perdue;Créée le;Lead;Dossier confirmé;Tél. dossier;Dates dossier;Créé le;Rapproché par;Motif"]
        .concat(
          [...sures.map((l) => ["fusion sûre", l] as const), ...aVerifier.map((l) => ["à vérifier", l] as const)].map(
            ([g, { fiche: f, verdict: v }]) =>
              [g, f.nom, tel(f), dates(f), f.created_at.slice(0, 10), f.kommo_lead_id ?? "", v.cible!.nom, tel(v.cible!), dates(v.cible!), v.cible!.created_at.slice(0, 10), v.raisons.join(" + "), v.motif]
                .map(esc)
                .join(";")
          )
        )
        .join("\n"),
    "utf8"
  );
  console.log("CSV écrit sur le Bureau : doublons-clients-perdus.csv");

  if (!process.argv.includes("--fusionner")) {
    console.log("\nAucune écriture. Relancer avec --fusionner pour traiter le groupe « fusion sûre ».");
    return;
  }
  // --tout : traite AUSSI le groupe "à vérifier". Réservé à une
  // validation explicite de Mélanie, cas par cas — jamais automatique.
  const aTraiter = process.argv.includes("--tout") ? [...sures, ...aVerifier] : sures;
  console.log(`\nFusion de ${aTraiter.length} fiches perdues…`);
  let ok = 0;
  for (const { fiche, verdict } of aTraiter) {
    try {
      await fusionner(fiche.id, verdict.cible!.id, verdict.cible!.nom || "");
      ok++;
      console.log(`  ✓ « ${fiche.nom} » → « ${verdict.cible!.nom} »`);
    } catch (e) {
      console.log(`  ✗ « ${fiche.nom} » : ${e instanceof Error ? e.message : e}`);
    }
  }
  console.log(`${ok}/${aTraiter.length} fusionnées.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
