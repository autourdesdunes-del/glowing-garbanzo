// Moyen de paiement d'un RDV paiement — stocké dans client.solde_mode,
// comme avant ce fichier : ces trois valeurs existaient déjà (RDV_MODES
// dans PaiementResteFlow), elles sont simplement rassemblées ici pour
// que la fiche client, Suivis, le Planning et le tableau de bord
// affichent tous la même chose.
//
// Les valeurs stockées ne changent pas (un dossier déjà enregistré
// reste lisible) ; seuls les libellés affichés sont explicites, à la
// demande de Mélanie (2026-12-16).
export const MODE_ESPECES_EUR = "Espèces EUR";
export const MODE_ESPECES_EGP = "Espèces EGP";
export const MODE_CB = "Carte bleue";

// L'ordre fait le défaut : espèces en euros d'abord, c'est le cas le
// plus courant. Avant, « Carte bleue » était en tête et se posait donc
// tout seul sur les RDV où personne n'avait choisi.
export const RDV_MODES = [MODE_ESPECES_EUR, MODE_ESPECES_EGP, MODE_CB] as const;
export type RdvMode = (typeof RDV_MODES)[number];

export const RDV_MODE_LABELS: Record<string, string> = {
  [MODE_ESPECES_EUR]: "Espèces (€)",
  [MODE_ESPECES_EGP]: "Espèces (livres égyptiennes)",
  [MODE_CB]: "Carte bancaire (terminal de l'agence)",
};

/** Libellé lisible d'un mode. Un mode inconnu (ou vide) s'affiche tel quel. */
export function libelleModeRdv(mode: string | null | undefined): string {
  const m = (mode || "").trim();
  if (!m) return "";
  return RDV_MODE_LABELS[m] ?? m;
}

/** Version courte, pour les pastilles où la place manque. */
export function libelleModeRdvCourt(mode: string | null | undefined): string {
  const m = (mode || "").trim();
  if (m === MODE_CB) return "💳 Carte bancaire";
  if (m === MODE_ESPECES_EUR) return "Espèces (€)";
  if (m === MODE_ESPECES_EGP) return "Espèces (EGP)";
  return m;
}

export function estPaiementCb(mode: string | null | undefined): boolean {
  return (mode || "").trim() === MODE_CB;
}

// 3 % prélevés par la banque sur un encaissement au terminal, refacturés
// au client. Jamais mélangés au prix des activités : ils vivent dans
// client.solde_frais_cb (migration 0231) et sortent en ligne séparée du
// résumé des paiements, pour que le CA des activités reste juste.
export const FRAIS_CB_PCT = 0.03;

/** Frais carte sur un montant, arrondis au centime. 795 € → 23,85 €. */
export function fraisCb(montant: number): number {
  const m = Number(montant) || 0;
  if (m <= 0) return 0;
  return Math.round(m * FRAIS_CB_PCT * 100) / 100;
}

/** Montant réellement à encaisser au terminal. 795 € → 818,85 €. */
export function montantAvecFraisCb(montant: number): number {
  const m = Number(montant) || 0;
  if (m <= 0) return 0;
  return Math.round((m + fraisCb(m)) * 100) / 100;
}

/**
 * Ce qu'il faut réellement encaisser pour un RDV, frais compris quand
 * c'est une carte. Les autres modes rendent le montant inchangé.
 */
export function montantAEncaisser(montant: number, mode: string | null | undefined): number {
  return estPaiementCb(mode) ? montantAvecFraisCb(montant) : Number(montant) || 0;
}

export const BADGE_TERMINAL_CB = "💳 Prendre le terminal CB";
