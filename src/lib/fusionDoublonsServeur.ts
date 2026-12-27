import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllRows } from "@/lib/supabase/fetchAll";
import {
  classerProspect,
  COLONNES_DOUBLON,
  indexerConfirmes,
  estClientPerdu,
  estCoteProspect,
  type FicheDoublon,
} from "@/lib/doublonsKommo";
import { COLONNES_FUSION, planifierFusion, type FicheFusion } from "@/lib/fusionProspect";

// Fusion automatique des doublons du groupe sûr, côté serveur.
//
// Mélanie, 2026-12-26 : "les doublons du groupe sûr fusionnent
// automatiquement, sans clic. Seuls les cas douteux affichent le bandeau."
// La règle de ce qui est "sûr" ne bouge pas d'un pouce — c'est la même
// que le rapport et le bandeau (lib/doublonsKommo.ts) : prospect
// antérieur au dossier confirmé, dates concordantes ou absentes, noms
// compatibles, un seul dossier candidat, aucun autre lead déjà rattaché.
// Tout le reste reste humain.
//
// Rien n'est jamais supprimé : la carte prospect est archivée et chaque
// fusion est journalisée dans fusions_doublons, donc réversible.

// Historique rattaché à la carte prospect — rien ne doit rester orphelin.
// Les réservations et paiements n'y figurent pas : une carte qui en porte
// n'entre jamais dans le groupe sûr (voir classerProspect).
const TABLES_HISTORIQUE = [
  "kommo_reponses_employe",
  "remarques_employe",
  "activity_log",
  "client_hotels",
] as const;

export type ResultatFusionAuto = {
  fusionnees: { prospect: string; client: string }[];
  erreurs: { prospect: string; message: string }[];
};

async function fusionnerUne(
  admin: SupabaseClient,
  prospectId: string,
  clientId: string
): Promise<void> {
  const [{ data: prospect }, { data: client }] = await Promise.all([
    admin.from("clients").select(COLONNES_FUSION).eq("id", prospectId).single(),
    admin.from("clients").select(COLONNES_FUSION).eq("id", clientId).single(),
  ]);
  if (!prospect || !client) throw new Error("fiche introuvable");

  const plan = planifierFusion(prospect as unknown as FicheFusion, client as unknown as FicheFusion, {
    auteur: "le rapprochement automatique",
    dateStr: new Date().toLocaleDateString("fr-FR"),
  });

  for (const table of TABLES_HISTORIQUE) {
    await admin.from(table).update({ client_id: clientId }).eq("client_id", prospectId);
  }

  // L'ordre compte : kommo_lead_id et kommo_contact_id portent un index
  // unique (migration 0027), la carte doit les relâcher avant que le
  // dossier confirmé les reprenne.
  const { error: errProspect } = await admin
    .from("clients")
    .update(plan.patchProspect)
    .eq("id", prospectId);
  if (errProspect) throw new Error(errProspect.message);

  const { error: errClient } = await admin
    .from("clients")
    .update(plan.patchClient)
    .eq("id", clientId);
  if (errClient) throw new Error(errClient.message);

  await admin.from("fusions_doublons").insert({
    prospect_id: prospectId,
    client_id: clientId,
    champs_copies: plan.champsCopies,
    prospect_avant: plan.prospectAvant,
    origine: "automatique",
    auteur: "",
  });
}

/**
 * Fusionne les doublons sûrs. `prospectId` limite le traitement à une
 * seule carte (chemin webhook / création de dossier) ; sans lui, toute
 * la base est passée en revue (cron quotidien).
 */
export async function fusionnerDoublonsSurs(
  admin: SupabaseClient,
  opts: { prospectId?: string } = {}
): Promise<ResultatFusionAuto> {
  // fetchAllRows, pas .select() seul : la table clients dépasse les 1000
  // lignes que PostgREST renvoie au maximum, et un dossier confirmé hors
  // de cette fenêtre ne serait jamais vu comme la cible d'un doublon.
  const { data } = await fetchAllRows<FicheDoublon>(
    admin,
    "clients",
    COLONNES_DOUBLON,
    "created_at",
    false
  );
  const confirmes = data.filter((c) => c.statut === "Client confirmé");
  // Les fiches "Client perdu" entrent dans la passe depuis le
  // 2026-12-26 : une conversation abandonnée côté Kommo pendant qu'une
  // conseillère créait le dossier à la main, c'est le même doublon qu'une
  // carte prospect restée ouverte — 28 cas retrouvés d'un coup, tous avec
  // le lead Kommo du mauvais côté. Mêmes conditions de sûreté, aucune
  // indulgence supplémentaire : les cas douteux restent dans le bandeau.
  const candidats = data.filter(
    (c) => (estCoteProspect(c) || estClientPerdu(c)) && (!opts.prospectId || c.id === opts.prospectId)
  );
  if (confirmes.length === 0 || candidats.length === 0) {
    return { fusionnees: [], erreurs: [] };
  }

  // Une carte qui porte déjà une réservation n'est jamais fusionnée
  // automatiquement — on les repère en une requête plutôt qu'une par
  // carte.
  const { data: resas } = await fetchAllRows<{ client_id: string }>(
    admin,
    "reservations",
    "client_id",
    "id",
    true
  );
  const avecResa = new Set(resas.map((r) => r.client_id));

  // Index construit une fois pour toute la passe — voir indexerConfirmes.
  const index = indexerConfirmes(confirmes);
  const out: ResultatFusionAuto = { fusionnees: [], erreurs: [] };
  for (const p of candidats) {
    const verdict = classerProspect(p, index, {
      aDesReservations: avecResa.has(p.id),
      inclurePerdus: true,
    });
    if (verdict.action !== "fusion_sure" || !verdict.cible) continue;
    try {
      await fusionnerUne(admin, p.id, verdict.cible.id);
      out.fusionnees.push({ prospect: p.nom || p.id, client: verdict.cible.nom || verdict.cible.id });
    } catch (e) {
      out.erreurs.push({ prospect: p.nom || p.id, message: e instanceof Error ? e.message : String(e) });
    }
  }
  return out;
}
