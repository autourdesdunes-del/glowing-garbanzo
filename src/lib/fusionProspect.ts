// Fusion d'une carte prospect dans un dossier client confirmé.
//
// Le dossier confirmé est TOUJOURS celui qu'on garde : ses activités, ses
// paiements et ses statuts ne sont jamais touchés. On lui rattache le lead
// Kommo, on complète seulement ses champs restés vides, puis la carte
// prospect est archivée — jamais supprimée.
//
// L'ordre d'écriture n'est pas négociable : kommo_lead_id et
// kommo_contact_id portent un index unique (migration 0027), donc la carte
// prospect doit les relâcher AVANT que le dossier confirmé les reprenne.
//
// Ce fichier ne parle à aucune base : il calcule le plan de fusion. Les
// appelants (script de nettoyage, webhook, AppShell) l'appliquent avec
// leur propre client Supabase, pour que la règle reste la même partout.

export type FicheFusion = Record<string, unknown> & {
  id: string;
  nom: string | null;
  statut: string;
  commentaires?: string | null;
};

// Champs recopiés du prospect vers le dossier confirmé, uniquement quand
// le dossier confirmé est vide pour ce champ — jamais l'inverse, on
// n'écrase pas ce qu'une conseillère a saisi. `commentaires` est traité à
// part (concaténation), et tout ce qui touche activités/paiements/statuts
// est volontairement absent de cette liste.
export const CHAMPS_RECOPIES = [
  // Identité et contact
  "telephone",
  "telephone_2",
  "email",
  "email_2",
  "pseudo_contact",
  "pseudo_contact_2",
  "pseudo_contact_secondaire",
  "canal",
  "canal_autre",
  "relation_grace_a",
  // Lien Kommo — la raison d'être de la fusion
  "kommo_lead_id",
  "kommo_contact_id",
  "kommo_pipeline_status_id",
  "kommo_pipeline_status_nom",
  // Ce que l'IA a compris de la conversation
  "kommo_resume",
  "kommo_programme_envoye_resume",
  "kommo_activites_interet",
  "kommo_activites_a_eviter",
  "kommo_hotel_estime",
  "kommo_sejour_debut_estime",
  "kommo_sejour_fin_estime",
  "kommo_nb_adultes_estime",
  "kommo_nb_enfants_estime",
  "kommo_ages_enfants_estime",
  "kommo_etape_detectee",
  "kommo_extraction_updated_at",
  // Historique des échanges et des relances
  "kommo_premier_echange_le",
  "kommo_demande_infos_envoyee_le",
  "kommo_last_client_message_at",
  "kommo_last_team_reply_at",
  "kommo_last_team_reply_par",
  "dernier_contact_date",
  "dernier_contact_par_id",
  "dernier_contact_par_nom",
  "nb_relances",
  // Séjour : seulement si le dossier gardé n'a rien. Une fusion
  // prospect → client confirmé ne les touche quasiment jamais (le
  // dossier confirmé a ses dates), mais une fusion entre deux fiches
  // client, elle, en a besoin — c'est la même fonction pour les deux.
  "hotel",
  "chambre",
  "date_debut",
  "date_fin",
  "adultes",
  "enfants",
  "bebes",
  "ages_enfants",
  "ages_bebes",
  "ages_ados",
] as const;

// Les identifiants Kommo doivent quitter la carte prospect : l'index
// unique interdit qu'ils vivent sur deux fiches, et c'est ce transfert
// qui fait que le prochain message entrant tombe sur le dossier confirmé
// au lieu de ressusciter la carte.
const CHAMPS_LIBERES = ["kommo_lead_id", "kommo_contact_id"] as const;

function estVide(v: unknown): boolean {
  return v === null || v === undefined || v === "" || v === 0;
}

export type PlanFusion = {
  /** À appliquer EN PREMIER, sur la carte prospect. */
  patchProspect: Record<string, unknown>;
  /** À appliquer ENSUITE, sur le dossier confirmé. */
  patchClient: Record<string, unknown>;
  /** Ce qui a été repris du prospect — journalisé pour pouvoir annuler. */
  champsCopies: Record<string, unknown>;
  /** L'état du prospect avant archivage — journalisé pour pouvoir annuler. */
  prospectAvant: Record<string, unknown>;
};

export function planifierFusion(
  prospect: FicheFusion,
  client: FicheFusion,
  opts: {
    auteur?: string;
    dateStr: string;
    /**
     * Champs à ne PAS recopier, même si le dossier gardé est vide.
     * Sert aux dossiers qu'on veut laisser strictement en l'état — le
     * dossier de groupe « Véronique MAGNAN (groupe Vincent XIMENEZ) »,
     * par exemple, ne doit pas hériter des dates de séjour d'une fiche
     * individuelle (demande de Mélanie, 2026-12-26).
     */
    champsExclus?: readonly string[];
  }
): PlanFusion {
  const exclus = new Set(opts.champsExclus ?? []);
  const champsCopies: Record<string, unknown> = {};
  for (const champ of CHAMPS_RECOPIES) {
    if (exclus.has(champ)) continue;
    if (estVide(client[champ]) && !estVide(prospect[champ])) {
      champsCopies[champ] = prospect[champ];
    }
  }

  // Les photos de passeport se cumulent au lieu de se remplacer : les
  // deux fiches peuvent en porter chacune une partie.
  const photosProspect = Array.isArray(prospect.passeport_photos) ? prospect.passeport_photos : [];
  if (photosProspect.length > 0) {
    const photosClient = Array.isArray(client.passeport_photos) ? client.passeport_photos : [];
    const fusionnees = Array.from(new Set([...photosClient, ...photosProspect]));
    if (fusionnees.length > photosClient.length) champsCopies.passeport_photos = fusionnees;
  }

  const par = opts.auteur ? ` par ${opts.auteur}` : "";
  const patchClient: Record<string, unknown> = {
    ...champsCopies,
    doublon_traite: true,
    commentaires: [
      client.commentaires,
      prospect.commentaires,
      `🔀 Carte prospect « ${prospect.nom} » fusionnée dans ce dossier le ${opts.dateStr}${par}.`,
    ]
      .filter(Boolean)
      .join("\n"),
  };
  if (client.doublon_possible_id === prospect.id) patchClient.doublon_possible_id = null;

  const prospectAvant: Record<string, unknown> = { statut: prospect.statut };
  for (const champ of CHAMPS_LIBERES) prospectAvant[champ] = prospect[champ] ?? null;

  const patchProspect: Record<string, unknown> = {
    statut: "Client annulé",
    kommo_lead_id: null,
    kommo_contact_id: null,
    doublon_traite: true,
    fusionne_dans_id: client.id,
    fusionne_le: new Date().toISOString(),
    commentaires: [
      prospect.commentaires,
      `🔀 Fusionnée dans le dossier de « ${client.nom} » le ${opts.dateStr}${par} — tout l'historique est sur cette fiche.`,
    ]
      .filter(Boolean)
      .join("\n"),
  };

  return { patchProspect, patchClient, champsCopies, prospectAvant };
}

/** Les colonnes à lire pour pouvoir planifier une fusion. */
export const COLONNES_FUSION = [
  "id",
  "nom",
  "statut",
  "commentaires",
  "doublon_possible_id",
  "passeport_photos",
  ...CHAMPS_RECOPIES,
].join(", ");
