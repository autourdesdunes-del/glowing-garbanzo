import {
  AssouanVerification,
  CatalogueItem,
  Client,
  Pack,
  PaiementEtape,
  PaiementPrevu,
  Remboursement,
  Reservation,
  ReservationOption,
  ReservationTarif,
} from "@/lib/types";
import { addDays, fmtAnnulationSuffix, todayStr, weekdayFr } from "@/lib/dates";
import { deaccent } from "@/lib/deaccent";
import {
  CHAMP_SITE_VISITE_CAIRE,
  CHAMPS_REQUIS_PRESETS,
  CRENEAUX_ACTIVITE,
  PROSPECT_STATUTS,
} from "@/lib/constants";

// Un client confirmé, séjour proche (dans les 14 jours, ou déjà en cours),
// sans aucune ligne dans "verifications" — utilisé à la fois par le rappel
// personnel (PersonalNudgeAlert) et par Suivis > Vérification de dossier,
// pour que les deux s'accordent sur la même définition de "en attente".
// `reservations` (optionnel, toutes activités tous clients confondus) : un
// client encore en Égypte (date_fin pas encore passée) mais dont il ne
// reste plus aucune activité à venir (tout est déjà passé ou annulé) n'a
// plus rien à vérifier avant une prochaine activité qui n'arrivera pas —
// inutile de continuer à le proposer (demande de Mélanie, 2026-10-19).
// Omis (défaut `[]`), ce filtre est ignoré — pour les appelants qui n'ont
// pas cette donnée sous la main.
export function estDossierNonVerifie(
  c: Client,
  clientsVerifies: Set<string>,
  reservations: Reservation[] = []
) {
  if (c.statut !== "Client confirmé" || !c.date_debut) return false;
  if (c.date_debut > addDays(todayStr(), 14)) return false;
  if (c.date_fin && c.date_fin < todayStr()) return false;
  if (clientsVerifies.has(c.id)) return false;
  if (reservations.length > 0 && prochaineActiviteDate(c.id, reservations) === null) return false;
  return true;
}

// Date de la prochaine activité à venir (non annulée, >= aujourd'hui) d'un
// client, ou null s'il n'en reste aucune — sert à trier "Vérification de
// dossier" par urgence réelle (prochaine activité), pas par date d'arrivée
// du séjour qui peut être passée depuis longtemps sur un long séjour
// (demande de Mélanie, 2026-10-19).
export function prochaineActiviteDate(clientId: string, reservations: Reservation[]): string | null {
  const today = todayStr();
  const dates = reservations
    .filter((r) => r.client_id === clientId && r.statut_resa !== "Annulée" && !!r.date_debut && r.date_debut >= today)
    .map((r) => r.date_debut as string);
  if (dates.length === 0) return null;
  return dates.reduce((min, d) => (d < min ? d : min));
}

// Date la plus récente parmi tous les signaux de contact réel avec un
// prospect — dernier_contact_date (posé manuellement, bouton "Relancé
// aujourd'hui") ET les deux dates auto-alimentées à chaque message Kommo
// (kommo_last_team_reply_at/kommo_last_client_message_at, déjà utilisées
// par Suivis > "Client sans réponse depuis 48h"). Se limiter au seul champ
// manuel — comme le faisaient les 4 copies de cette logique avant d'être
// fusionnées ici (DashboardView/PersonalNudgeAlert/ManagerView/
// appShellNav) — faisait perdre toute relance faite directement sur
// WhatsApp/Kommo : un prospect à qui l'équipe venait de répondre restait
// compté "sans relance récente" tant que personne n'avait aussi cliqué le
// bouton dans le CRM, ce qui n'arrivait presque jamais en pratique.
export function derniereActiviteProspect(c: Client): string | null {
  const dates = [c.dernier_contact_date, c.kommo_last_team_reply_at, c.kommo_last_client_message_at].filter(
    (d): d is string => !!d
  );
  if (dates.length === 0) return null;
  return dates.reduce((latest, d) => (Date.parse(d) > Date.parse(latest) ? d : latest));
}

function joursDepuis(iso: string) {
  return Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
}

// Nombre de jours depuis la dernière activité connue sur ce prospect — pour
// un badge "X jours sans réponse" sur les cartes Kanban. null si jamais
// aucun signal (ne devrait pas arriver, created_at sert toujours de repli).
export function joursSansReponseProspect(c: Client): number | null {
  const derniere = derniereActiviteProspect(c) || c.created_at;
  return derniere ? joursDepuis(derniere) : null;
}

// Un prospect sans relance récente — le seuil dépend de la proximité du
// séjour (2 jours si arrivée sous 7j, 5 si sous 30j, 10 sinon), sans jamais
// dispenser un prospect dont la date de séjour n'est pas encore connue
// (très fréquent en tout début de discussion — sans ce cas, la quasi-
// totalité des prospects n'apparaissaient jamais comme "à relancer").
export function prospectStagnant(c: Client): boolean {
  if (!PROSPECT_STATUTS.includes(c.statut)) return false;
  const jours = joursSansReponseProspect(c) ?? 0;
  if (!c.date_debut) return jours >= 10;
  if (c.date_debut < todayStr()) return false;
  const avant = Math.round((Date.parse(c.date_debut) - Date.parse(todayStr())) / 86400000);
  const seuil = avant <= 7 ? 2 : avant <= 30 ? 5 : 10;
  return jours >= seuil;
}

// Score de tri du Kanban Prospects : combine "depuis quand pas de
// réponse" ET "à quelle vitesse approche le départ", sans inventer une
// nouvelle formule — c'est exactement le dépassement du délai de relance
// déjà utilisé par prospectStagnant (2/5/10 jours selon la proximité du
// départ), juste renvoyé en continu plutôt qu'en oui/non. Plus le nombre
// est grand, plus le prospect a dépassé son propre délai de relance.
// Un départ déjà passé (plus de relance à faire, voir prospectStagnant)
// est renvoyé tout en bas du tri, pas en haut.
export function urgenceProspect(c: Client): number {
  const jours = joursSansReponseProspect(c) ?? 0;
  if (!c.date_debut) return jours - 10;
  if (c.date_debut < todayStr()) return -Infinity;
  const avant = Math.round((Date.parse(c.date_debut) - Date.parse(todayStr())) / 86400000);
  const seuil = avant <= 7 ? 2 : avant <= 30 ? 5 : 10;
  return jours - seuil;
}

// Sous-ensemble de prospectStagnant à donner à relancer concrètement à
// l'équipe : un séjour déjà en cours, une arrivée dans les 15 jours, ou un
// message précis resté sans réponse plus de 48h ("Programme envoyé" /
// "Demande d'infos envoyée"). prospectStagnant seul remonte 500+ dossiers
// (y compris "date à définir" ou des départs dans 6 mois) — ingérable
// comme liste de tâches quotidienne ; celle-ci ne garde que ce qui mérite
// vraiment une relance aujourd'hui. Les autres restent visibles dans le
// Kanban/le total, juste pas dans la file de travail de l'équipe.
// `date_debut` est presque toujours vide pour un prospect (champ rempli à
// la main, seulement une fois le séjour confirmé) — sans le repli sur
// l'estimation IA déduite de la conversation Kommo
// (kommo_sejour_debut_estime, même logique que sur les cartes du Kanban),
// cette fonction ne remontait jamais aucun résultat, y compris sur les
// vraies données.
export function prospectRelanceUrgente(c: Client): boolean {
  // Programme/devis envoyé ou demande d'infos envoyée : on attend une
  // réponse à un message précis, pas une relance générique — 48h
  // suffisent pour justifier l'action, peu importe la proximité du séjour
  // (encore une estimation la plupart du temps à ce stade).
  if (c.statut === "Programme envoyé" || c.statut === "Demande d'infos envoyée") {
    // Même garde "séjour pas déjà passé" que le reste de la fonction plus
    // bas — sans elle, un prospect dont le séjour est révolu depuis
    // longtemps restait compté "à relancer" indéfiniment simplement parce
    // que son statut Kommo était resté sur l'un de ces deux-là (demande de
    // Mélanie, 2026-12-13).
    const debutPE = c.date_debut || c.kommo_sejour_debut_estime;
    const finPE = c.date_fin || c.kommo_sejour_fin_estime;
    if (debutPE && (finPE || debutPE) < todayStr()) return false;
    return (joursSansReponseProspect(c) ?? 0) >= 2;
  }

  if (!prospectStagnant(c)) return false;
  const debut = c.date_debut || c.kommo_sejour_debut_estime;
  if (!debut) return false;
  const fin = c.date_fin || c.kommo_sejour_fin_estime;
  if (fin && debut <= todayStr() && todayStr() <= fin) return true; // en Égypte
  return debut >= todayStr() && debut <= addDays(todayStr(), 15);
}

// Deuxième rideau de "Prospects à relancer" (DashboardView), déplié à la
// demande par paquets de 20 — la tuile et la liste du haut ne changent pas.
//
// Mesuré le 2026-11-30 : prospectRelanceUrgente ne retenait que 86 dossiers
// alors que 1 064 prospects ouverts n'apparaissaient dans aucune liste —
// 944 faute de date de séjour (le `if (!debut) return false` ci-dessus) et
// 120 parce que le départ est à plus de 15 jours. Or l'absence de date est
// précisément le symptôme : la conversation est morte au moment où on a
// demandé les dates (451 dossiers marqués "Infos demandées" côté Kommo).
// Le silence médian des prospects ouverts était de 28 jours.
//
// On écarte ici ce qui est réellement mort — séjour déjà passé, ou plus
// aucune nouvelle depuis 90 jours — pour que le dépliant ne serve pas de
// cimetière.
const RESERVE_SILENCE_MAX_JOURS = 90;

export function prospectReserveRelance(c: Client): boolean {
  if (!PROSPECT_STATUTS.includes(c.statut)) return false;
  if (prospectRelanceUrgente(c)) return false; // déjà dans la liste du haut
  const debut = c.date_debut || c.kommo_sejour_debut_estime;
  const fin = c.date_fin || c.kommo_sejour_fin_estime;
  // Séjour terminé : plus rien à vendre, le dossier est clos de fait.
  if (debut && (fin || debut) < todayStr()) return false;
  const jours = joursSansReponseProspect(c);
  if (jours === null) return false; // aucune trace d'échange : rien à relancer
  if (jours > RESERVE_SILENCE_MAX_JOURS) return false;
  return jours >= 2;
}

// Tri du dépliant, volontairement différent de celui de la liste du haut
// (DashboardView trie par date de séjour puis urgenceProspect) : d'abord
// les départs connus les plus proches, puis les dossiers sans date **du
// silence le plus récent au plus ancien**. Quelqu'un qui s'est tu il y a
// dix jours répond encore ; au-delà de deux mois, presque jamais — l'ordre
// inverse ferait travailler l'équipe sur les dossiers les moins
// récupérables en premier.
export function trierProspectsReserve(clients: Client[]): Client[] {
  return clients
    .filter(prospectReserveRelance)
    .sort((a, b) => {
      const da = a.date_debut || a.kommo_sejour_debut_estime || "";
      const db = b.date_debut || b.kommo_sejour_debut_estime || "";
      if (da && db && da !== db) return da.localeCompare(db);
      if (da && !db) return -1;
      if (!da && db) return 1;
      return (joursSansReponseProspect(a) ?? 0) - (joursSansReponseProspect(b) ?? 0);
    });
}

// Le solde reste unique par séjour (règle métier — jamais un solde par
// activité), mais l'équipe doit pouvoir choisir explicitement son statut de
// paiement depuis n'importe quelle activité (les choses ne se passent pas
// toujours comme prévu). Chaque option ci-dessous correspond à une
// combinaison précise des champs solde_* du client, appliquée d'un coup.
export type StatutPaiementKey =
  | "paye_eur"
  | "paye_egp"
  | "paye_cb"
  | "paye_virement"
  | "paye_paypal"
  | "paye_mixte"
  | "attente"
  | "attente_paypal"
  | "rdv_planifie"
  | "activite_cb"
  | "activite_eur"
  | "activite_egp"
  | "activite_virement"
  | "paye_agence";

export const STATUT_PAIEMENT_OPTIONS: {
  key: StatutPaiementKey;
  label: string;
  className: string;
  patch: (r: Reservation) => Partial<Client>;
}[] = [
  {
    key: "paye_eur",
    label: "Payé - en espèces en €",
    className: "bg-green-50 text-green-700",
    patch: () => ({ solde_paye: true, solde_mode: "Espèces EUR" }),
  },
  {
    key: "paye_egp",
    label: "Payé - en livres égyptiennes",
    className: "bg-green-50 text-green-700",
    patch: () => ({ solde_paye: true, solde_mode: "Espèces EGP" }),
  },
  {
    key: "paye_cb",
    label: "Payé - carte bleue",
    className: "bg-green-50 text-green-700",
    patch: () => ({ solde_paye: true, solde_mode: "Carte bleue" }),
  },
  {
    key: "paye_virement",
    label: "Payé - virement bancaire",
    className: "bg-green-50 text-green-700",
    patch: () => ({ solde_paye: true, solde_mode: "Virement bancaire" }),
  },
  {
    key: "paye_paypal",
    label: "Payé - PayPal ✅",
    className: "bg-green-50 text-green-700",
    patch: () => ({ solde_paye: true, solde_mode: "PayPal" }),
  },
  {
    key: "paye_mixte",
    label: "Payé - modes différents",
    className: "bg-green-50 text-green-700",
    patch: () => ({ solde_paye: true, solde_mode: "Modes différents" }),
  },
  {
    key: "attente",
    label: "En attente",
    className: "bg-yellow-100 text-yellow-700",
    patch: () => ({
      solde_paye: false,
      solde_mode: "Virement bancaire",
      solde_activite_id: null,
      solde_rdv_heure: "",
      solde_rdv_lieu: "",
      // Sans ce reset, rebasculer un client d'un RDV déjà validé vers "En
      // attente" laissait solde_rdv_valide à true — si "RDV" est resélectionné
      // plus tard, PaiementResteFlow saute directement à la vue "déjà validé"
      // (heure/lieu vides) au lieu de redemander les infos du rendez-vous.
      solde_rdv_valide: false,
      // Sans ce reset, un RDV marqué "finalisé" (solde_paye=true à ce
      // moment-là) puis rebasculé sur un autre statut via ce menu gardait
      // solde_rdv_finalise à true — s'il était un jour remarqué "Payé" par
      // un autre biais, le badge réaffichait à tort "rendez-vous paiement
      // finalisé" pour un règlement qui n'a rien à voir avec ce RDV.
      solde_rdv_finalise: false,
      // Idem pour paiement_integral_mode (partagé avec l'étape Paiements,
      // voir RdvPaiementCreationModal/PaiementResteFlow) : sinon rouvrir
      // cette étape affichait encore le panneau RDV alors que ce menu
      // rapide dit "En attente".
      paiement_integral_mode: "",
    }),
  },
  {
    key: "attente_paypal",
    label: "En attente - PayPal",
    className: "bg-yellow-100 text-yellow-700",
    patch: () => ({
      solde_paye: false,
      solde_mode: "PayPal",
      solde_activite_id: null,
      solde_rdv_heure: "",
      solde_rdv_lieu: "",
      solde_rdv_valide: false,
      // Sans ce reset, un RDV marqué "finalisé" (solde_paye=true à ce
      // moment-là) puis rebasculé sur un autre statut via ce menu gardait
      // solde_rdv_finalise à true — s'il était un jour remarqué "Payé" par
      // un autre biais, le badge réaffichait à tort "rendez-vous paiement
      // finalisé" pour un règlement qui n'a rien à voir avec ce RDV.
      solde_rdv_finalise: false,
      paiement_integral_mode: "",
    }),
  },
  {
    key: "rdv_planifie",
    label: "RDV paiement planifié",
    className: "bg-blue-100 text-blue-700",
    patch: () => ({
      solde_paye: false,
      solde_activite_id: null,
      solde_rdv_lieu: "À définir",
    }),
  },
  {
    key: "activite_cb",
    label: "Paiement à l'activité - CB",
    className: "bg-orange-100 text-orange-700",
    // Même reset que "attente"/"attente_paypal" ci-dessus — sans lui, un
    // client passé par un statut RDV avant restait détecté "RDV paiement"
    // (Suivis, Dashboard) pour toujours, même une fois basculé sur
    // "à l'activité" (vécu sur Joël Marin).
    patch: (r) => ({
      solde_paye: false,
      solde_mode: "Carte bleue",
      solde_activite_id: r.id,
      solde_rdv_heure: "",
      solde_rdv_lieu: "",
      solde_rdv_valide: false,
      // Sans ce reset, un RDV marqué "finalisé" (solde_paye=true à ce
      // moment-là) puis rebasculé sur un autre statut via ce menu gardait
      // solde_rdv_finalise à true — s'il était un jour remarqué "Payé" par
      // un autre biais, le badge réaffichait à tort "rendez-vous paiement
      // finalisé" pour un règlement qui n'a rien à voir avec ce RDV.
      solde_rdv_finalise: false,
      paiement_integral_mode: "",
    }),
  },
  {
    key: "activite_eur",
    label: "Paiement à l'activité - en €",
    className: "bg-orange-100 text-orange-700",
    patch: (r) => ({
      solde_paye: false,
      solde_mode: "Espèces EUR",
      solde_activite_id: r.id,
      solde_rdv_heure: "",
      solde_rdv_lieu: "",
      solde_rdv_valide: false,
      // Sans ce reset, un RDV marqué "finalisé" (solde_paye=true à ce
      // moment-là) puis rebasculé sur un autre statut via ce menu gardait
      // solde_rdv_finalise à true — s'il était un jour remarqué "Payé" par
      // un autre biais, le badge réaffichait à tort "rendez-vous paiement
      // finalisé" pour un règlement qui n'a rien à voir avec ce RDV.
      solde_rdv_finalise: false,
      paiement_integral_mode: "",
    }),
  },
  {
    key: "activite_egp",
    label: "Paiement à l'activité - en EGP",
    className: "bg-orange-100 text-orange-700",
    patch: (r) => ({
      solde_paye: false,
      solde_mode: "Espèces EGP",
      solde_activite_id: r.id,
      solde_rdv_heure: "",
      solde_rdv_lieu: "",
      solde_rdv_valide: false,
      // Sans ce reset, un RDV marqué "finalisé" (solde_paye=true à ce
      // moment-là) puis rebasculé sur un autre statut via ce menu gardait
      // solde_rdv_finalise à true — s'il était un jour remarqué "Payé" par
      // un autre biais, le badge réaffichait à tort "rendez-vous paiement
      // finalisé" pour un règlement qui n'a rien à voir avec ce RDV.
      solde_rdv_finalise: false,
      paiement_integral_mode: "",
    }),
  },
  {
    key: "activite_virement",
    label: "Paiement à l'activité - virement bancaire",
    className: "bg-orange-100 text-orange-700",
    patch: (r) => ({
      solde_paye: false,
      solde_mode: "Virement bancaire",
      solde_activite_id: r.id,
      solde_rdv_heure: "",
      solde_rdv_lieu: "",
      solde_rdv_valide: false,
      solde_rdv_finalise: false,
      paiement_integral_mode: "",
    }),
  },
  {
    key: "paye_agence",
    label: "Payé - pris en charge par l'agence",
    className: "bg-green-50 text-green-700",
    patch: () => ({ solde_paye: true, solde_mode: "Espèces EUR" }),
  },
];

// Mode de règlement (texte tel qu'affiché/stocké, ex. "Espèces EUR",
// "PayPal"...) → clé de badge correspondante — réutilisé partout où un
// paiement vient d'être encaissé dans un mode précis et qu'il faut décider
// quel badge lui donner (résumé d'un seul solde marqué payé, reprise,
// paiement mixte...), plutôt que de dupliquer cette table dans chaque
// composant appelant.
export const MODE_TO_PAIEMENT_STATUT_KEY: Record<string, StatutPaiementKey> = {
  "Espèces EUR": "paye_eur",
  "Espèces EGP": "paye_egp",
  "Carte bleue": "paye_cb",
  "Virement bancaire": "paye_virement",
  PayPal: "paye_paypal",
  "Modes différents": "paye_mixte",
};

export function paiementStatutKey(client: Client, r: Reservation): StatutPaiementKey {
  // Une reprise encore ouverte (activité ajoutée après un solde déjà réglé,
  // voir reprise_activite_ids) a son propre règlement, distinct de celui du
  // solde d'origine — sans cette garde, dès que le solde d'une AUTRE
  // activité passait "payé", ce badge affichait "Payé" ici aussi alors que
  // son propre règlement restait dû (vécu sur Carine LELOIR : Speedboat
  // payé au virement → Le Caire en bus / Safari quad affichaient "Payé" à
  // tort malgré 180 € encore en attente).
  const repriseIds =
    Array.isArray(client.reprise_activite_ids) && client.reprise_activite_ids.length > 0
      ? client.reprise_activite_ids
      : client.reprise_activite_id
        ? [client.reprise_activite_id]
        : [];
  if (Number(client.reprise_montant) > 0 && repriseIds.includes(r.id)) {
    return client.reprise_mode === "PayPal" ? "attente_paypal" : "attente";
  }
  if (client.solde_paye) {
    if (client.solde_mode === "Modes différents") return "paye_mixte";
    if (client.solde_mode === "Espèces EGP") return "paye_egp";
    if (client.solde_mode === "Carte bleue") return "paye_cb";
    if (client.solde_mode === "Virement bancaire") return "paye_virement";
    if (client.solde_mode === "PayPal") return "paye_paypal";
    return "paye_eur";
  }
  if (client.solde_activite_id === r.id) {
    if (client.solde_mode === "Espèces EGP") return "activite_egp";
    if (client.solde_mode === "Carte bleue") return "activite_cb";
    return "activite_eur";
  }
  if (!client.solde_activite_id && (client.solde_rdv_heure || client.solde_rdv_lieu)) {
    return "rdv_planifie";
  }
  return client.solde_mode === "PayPal" ? "attente_paypal" : "attente";
}


// Marquer le solde payé (badge vert "Payé - ...") déclare tout le séjour
// réglé, acompte compris (règle du solde unique — voir paiementProgress) :
// si l'acompte est encore "en attente" à ce moment-là, il faut le
// signaler avant de continuer, sinon un acompte PayPal jamais réellement
// encaissé se retrouve compté comme payé partout sans que personne ne
// l'ait vérifié.
export function soldeInclutAcompteImpaye(client: Client): boolean {
  // Ne dépend plus de paiement_type : un acompte validé reste dû même si le
  // type est rebasculé sur "intégral" après coup (voir le commentaire sur
  // acompteEngage plus bas — un changement de type ne doit jamais faire
  // disparaître un engagement ou un encaissement réel).
  return client.acompte_valide && !client.acompte_paye;
}

// Même calcul que le récapitulatif "Paiements" de la fiche client (acompte
// + étapes libres + avoir, plus le solde si déjà marqué payé) — factorisé
// ici pour que paiementBadge s'appuie sur exactement la même réalité,
// jamais une version approximative recalculée à part.
export function paiementProgress(
  client: Client,
  reservations: Reservation[],
  resaOptions: Record<string, ReservationOption[]>,
  resaTarifs: Record<string, ReservationTarif[]>,
  etapes: PaiementEtape[] = []
): { totalSejour: number; totalPaye: number; reste: number; soldeRestant: number; soldeMontantRegle: number } {
  const totalSejour = totalSejourMontant(client, reservations, resaOptions, resaTarifs);
  // Compte dès qu'un acompte est réellement encaissé/validé, quel que soit
  // le type de paiement actuellement affiché — rebasculer "Type de
  // paiement" sur "intégral" après coup ne doit jamais faire disparaître de
  // l'argent réellement reçu (vécu : 390€ d'acompte PayPal bel et bien
  // encaissés disparaissaient du total "Payé" dès que le menu changeait).
  const acomptePaye = client.acompte_paye ? Number(client.acompte_montant) || 0 : 0;
  // Un acompte validé (montant/mode fixés) suit son propre règlement même
  // s'il n'est pas encore physiquement encaissé — jamais compté dans ce qui
  // reste dû À LA DESTINATION, sous peine de fusionner les deux montants
  // (vécu : acompte PayPal de 390€ non encaissé + solde de 2260€ à une
  // activité affichés comme "2650€ en retard" sur cette seule activité).
  const acompteEngage = client.acompte_valide ? Number(client.acompte_montant) || 0 : 0;
  // reservationsActives(), pas reservations brut : sinon un avoir utilisé
  // sur une activité ensuite annulée reste compté dans le total payé alors
  // que l'activité qu'il finançait n'existe plus dans totalSejour.
  const avoirUtilise = avoirUtiliseTotal(reservationsActives(reservations));
  const etapesSum = etapes.reduce((s, e) => s + (Number(e.montant) || 0), 0);
  const soldeRestant = Math.max(totalSejour - acompteEngage - etapesSum - avoirUtilise, 0);
  // Le solde ne peut jamais couvrir plus que ce qui a été réellement figé au
  // moment du règlement (client.solde_montant) — sinon une activité ajoutée
  // après un solde déjà payé grossit totalSejour et se retrouve absorbée en
  // silence dans un "Payé" qui n'a jamais couvert cette nouvelle activité.
  // Le pop-up de reprise (checkRepriseApresAjout) ne suffit pas à s'en
  // protéger : il ne se déclenche qu'une fois, juste après l'ajout, et rien
  // ne le rejoue si on est interrompu avant de le valider. solde_montant à
  // 0 = jamais renseigné (anciennes données) : on garde alors l'ancien
  // calcul plutôt que d'écraser à tort un solde légitimement payé.
  const soldeBaseline = Number(client.solde_montant) > 0 ? Number(client.solde_montant) : totalSejour;
  // Équivalent de soldeRestant, mais figé au total du séjour tel qu'il
  // était AU MOMENT du règlement (soldeBaseline) plutôt que recalculé en
  // direct — sinon supprimer une activité après coup fait rétrécir
  // soldeRestant, et donc "ce qui a été payé", alors que rien n'a changé
  // dans ce qui a réellement été encaissé (vécu : Camille Mancheron, solde
  // réglé "Espèces EUR" sans solde_montant_recu renseigné, tombé de 537€ à
  // 277€ après l'annulation d'une activité). acompte/étapes/avoir ne
  // varient pas rétroactivement : seul totalSejour bouge, donc figer
  // soldeBaseline suffit à figer le net correspondant.
  const soldeRestantBaseline = Math.max(soldeBaseline - acompteEngage - etapesSum - avoirUtilise, 0);
  // Quand le montant réellement encaissé (solde_montant_recu) diffère de ce
  // qui était dû (ex. 87,04€ reçus au lieu de 90€, oubli "Entre proches") —
  // voir marquerEncaisse() dans PaiementResteFlow.tsx — c'est CE montant qui
  // doit compter comme payé, jamais le total théorique du séjour (vécu :
  // dossier Emilie Jean-Louis, 2,96€ manquants affichés comme "reste 0€").
  // Ce montant encaissé est un FAIT historique : jamais plafonné par
  // soldeRestant, qui lui bouge dès qu'une activité est supprimée/ajoutée
  // après coup — sinon supprimer puis remettre une activité faisait
  // apparaître un solde réellement encaissé (2745€) comme s'il n'en
  // restait que 2400€ (vécu : Ethan Hayoz, demande de Mélanie, 2026-10-15 :
  // un montant déjà payé ne doit jamais s'ajuster tout seul, même s'il
  // dépasse maintenant le total du séjour).
  const soldeDu =
    client.solde_montant_recu > 0 ? Number(client.solde_montant_recu) || 0 : soldeRestantBaseline;
  // soldeDu est déjà un fait figé (solde_montant_recu réellement encaissé,
  // ou soldeRestantBaseline calculé sur soldeBaseline — ni l'un ni l'autre
  // ne dépend de totalSejour en direct) : une croissance de totalSejour
  // après coup (nouvelle activité, ou prix d'une activité existante qui
  // change — ex. supplément Grand Egyptian Museum ajouté après le
  // règlement) se répercute déjà intégralement sur "reste" via totalSejour
  // lui-même, sans qu'il faille en plus la soustraire ici. La déduire
  // revenait à compter cette croissance deux fois (vécu : Marion FERRANTE,
  // supplément GEM de 60€ ajouté après solde réglé → "reste" affichait
  // 120€ au lieu de 60€, demande de Mélanie, 2026-11-11).
  const soldeCouvert = client.solde_paye ? soldeDu : 0;
  const totalPaye = acomptePaye + etapesSum + avoirUtilise + soldeCouvert;
  return {
    totalSejour,
    totalPaye,
    reste: Math.max(totalSejour - totalPaye, 0),
    soldeRestant,
    // Montant à afficher pour la ligne "Solde" du résumé chronologique des
    // paiements (client-steps.tsx) — le même fait figé que soldeDu
    // ci-dessus, jamais recalculé en direct une fois le solde payé.
    soldeMontantRegle: soldeDu,
  };
}


// Activité ciblée par un règlement "de reprise" (nouvelle activité ajoutée
// après un solde déjà entièrement réglé, voir client.reprise_* et le
// pop-up dédié dans PaiementsStep) : l'activité choisie à la main si le
// mode passe par une activité précise, sinon la prochaine activité à venir
// pour PayPal/virement — jamais mêlée au solde d'origine, qui reste "payé"
// partout ailleurs (règle du solde unique : ce qui était réglé avant le
// reste réglé, seule la nouveauté suit ce nouveau paiement).
export function repriseActiviteCible(client: Client, reservations: Reservation[]): Reservation | null {
  if (!(Number(client.reprise_montant) > 0)) return null;
  // L'activité choisie à la main dans le pop-up (reprise_activite_id,
  // toujours demandée depuis le 2026-09-14, y compris en PayPal/virement —
  // voir confirmerReprise dans ClientDetail.tsx) est prioritaire dans TOUS
  // les modes : c'est elle qui décide où affiche le rappel détaillé "⚠️
  // montant mode", jamais une devinette après coup. Sans cette priorité,
  // choisir explicitement "Le Caire en bus" dans le pop-up n'empêchait pas
  // le rappel de retomber sur la plus récemment créée (Safari quad) —
  // vécu sur Carine LELOIR le 2026-09-14.
  if (client.reprise_activite_id) {
    const cible = reservationsActives(reservations).find((r) => r.id === client.reprise_activite_id);
    if (cible) return cible;
  }
  // Repli pour les dossiers créés avant que l'activité soit systématiquement
  // demandée (reprise_activite_id vide malgré une reprise en attente) : on
  // cible la plus récemment AJOUTÉE (jamais celle qui porte déjà le solde
  // figé, solde_activite_id, elle est réglée par définition), plutôt que la
  // plus proche par date de séjour.
  const actives = reservationsActives(reservations).filter((r) => r.id !== client.solde_activite_id);
  return [...actives].sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""))[0] || null;
}

// Ensemble des activités dont le badge PRINCIPAL doit passer "En attente".
// Ne se base JAMAIS sur la seule activité choisie pour le rappel détaillé
// (repriseActiviteCible) en PayPal/virement : cette activité-là ne reçoit
// qu'UN rappel visuel en plus, elle ne "couvre" pas les autres. Sans point
// de collecte physique, la seule règle qui ne montre jamais à tort "Payé"
// sur une activité réellement impayée est de traiter TOUTES les activités
// actives hors solde comme en attente. Vécu deux fois sur Carine LELOIR le
// 2026-09-14 : d'abord en ciblant la plus récente, puis en ciblant
// uniquement l'activité choisie à la main dans le pop-up (Le Caire en bus)
// — dans les deux cas l'autre activité (Safari quad) retombait à tort sur
// "Payé - en espèces en €" alors que son coût n'est pas réglé. Mode
// espèces/CB/EGP (point de collecte physique explicite) : comportement
// inchangé, une seule activité renvoyée.
export function repriseActivitesCibles(client: Client, reservations: Reservation[]): Reservation[] {
  if (!(Number(client.reprise_montant) > 0)) return [];
  if (client.reprise_mode !== "PayPal" && client.reprise_mode !== "Virement bancaire") {
    const cible = repriseActiviteCible(client, reservations);
    return cible ? [cible] : [];
  }
  return reservationsActives(reservations).filter((r) => r.id !== client.solde_activite_id);
}

// Activité active la plus proche à venir (aujourd'hui compris), sinon la
// plus récente déjà passée — sert à choisir UNE carte de référence quand un
// règlement (reprise, ou solde réglé à distance en PayPal/virement — voir
// paiementBadge) ne se rattache à aucune activité précise. Sans ce choix
// unique, chaque activité active recevrait indépendamment le même badge
// "En attente" dupliqué sur toutes les cartes à la fois (vécu : badge
// "En attente - PayPal" affiché sur les 3 activités d'un même séjour). Se
// décale automatiquement sur la suivante dès qu'une date est dépassée,
// puisque reservationsActives()/le filtre par date sont recalculés à
// chaque appel plutôt que figés une fois pour toutes.
export function prochaineActiviteActive(reservations: Reservation[]): Reservation | null {
  const actives = reservationsActives(reservations).filter((r) => r.date_debut);
  const prochaine = [...actives]
    .filter((r) => (r.date_debut || "") >= todayStr())
    .sort((a, b) => (a.date_debut || "").localeCompare(b.date_debut || ""))[0];
  if (prochaine) return prochaine;
  return [...actives].sort((a, b) => (b.date_debut || "").localeCompare(a.date_debut || ""))[0] || null;
}


export function paiementBadge(
  client: Client,
  r: Reservation,
  reservations?: Reservation[],
  resaOptions?: Record<string, ReservationOption[]>,
  resaTarifs?: Record<string, ReservationTarif[]>,
  etapes?: PaiementEtape[]
): { label: string; className: string } | null {
  // Un avoir appliqué directement sur cette activité (pas via le solde
  // global) doit la faire passer au vert dès qu'il en couvre le total,
  // indépendamment de client.solde_paye — sinon une activité entièrement
  // financée par un avoir reste affichée "non réglé" (vécu : plongée
  // d'Iman KASRI financée par un avoir de 100€ restée en rouge).
  if (resaOptions && resaTarifs) {
    const total = resaTotalMontant(r, client, resaOptions[r.id] || [], resaTarifs[r.id] || []);
    if (Number(r.avoir_utilise) > 0 && Number(r.avoir_utilise) >= total - 0.01) {
      return { label: "Payé (avoir)", className: "bg-green-50 text-green-700" };
    }
  }

  // Depuis le 16/09 (demande de Mélanie) : badge indépendant par activité
  // (r.paiement_statut), modifiable via le menu déroulant sans jamais
  // toucher au solde partagé du client ni à une reprise en attente sur une
  // autre activité. L'ancien système dérivait ce badge de client.solde_*
  // (paiementStatutKey) avec toute une couche d'heuristiques (reprise
  // ciblée, prochaine activité, "presque payé", croissance non couverte...)
  // pour éviter qu'un même solde projeté sur plusieurs cartes n'en mente
  // sur une seule — nécessaire tant que le badge N'ÉTAIT QU'une projection
  // d'un état partagé. Une fois chaque activité vraiment indépendante, ce
  // problème disparaît de lui-même : ce qui est enregistré ici EST la
  // vérité de cette carte, point final (voir migration 0131 — "attente"
  // par défaut pour toute nouvelle activité, jamais hérité d'un solde déjà
  // payé). Le contexte complet (reste à payer réel, reprise en cours)
  // continue de vivre dans l'onglet Paiements (activitePaiementWarning),
  // seul endroit qui doit trancher un vrai règlement.
  const key = (r.paiement_statut || "attente") as StatutPaiementKey;
  const opt =
    STATUT_PAIEMENT_OPTIONS.find((o) => o.key === key) || STATUT_PAIEMENT_OPTIONS.find((o) => o.key === "attente")!;
  return { label: opt.label, className: opt.className };
}

// Badge de paiement d'une activité annulée — distinct du badge de solde
// global (paiementBadge) : reflète ce qui a été réellement réglé sur CETTE
// activité avant qu'elle ne soit annulée, complété par ce qui a été décidé
// au remboursement. Partagé entre la fiche client (ItineraryView) et la vue
// Réservations globale (PlanningView) pour qu'une activité annulée ne
// s'affiche jamais avec le badge de paiement "en direct" (trompeur — une
// activité annulée et déjà remboursée ne doit jamais pouvoir se remarquer
// "Payé" par erreur).
export function badgeAnnulation(
  r: Reservation,
  remboursements: Remboursement[] = []
): { label: string; className: string } {
  if (!r.annulation_paye_avant) {
    return { label: "Non payée", className: "bg-neutral-100 text-neutral-500" };
  }
  if (r.annulation_remb_avoir === "rembourse") {
    // Le choix "rembourse" fait à l'annulation ne dit que ce qui est
    // PRÉVU, pas ce qui a réellement été traité — sans vérifier le statut
    // du remboursement lui-même, "Payée — remboursée" s'affichait dès
    // l'annulation, avant même que l'argent ne soit reparti. On ne
    // l'affiche qu'une fois le remboursement effectivement "Effectué" —
    // faute de le retrouver (donnée jamais créée, ou déjà supprimée), on
    // reste prudent plutôt que d'affirmer à tort que c'est fait.
    const remb = remboursements.find((rb) => rb.activite_id === r.id);
    if (!remb || remb.statut !== "Effectué") {
      return { label: "Payée — en attente de remboursement", className: "bg-orange-100 text-orange-700" };
    }
    return { label: "Payée — remboursée", className: "bg-[#0F5C56]/10 text-[#0F5C56]" };
  }
  if (r.annulation_remb_avoir === "avoir") {
    return { label: "Payée — avoir créé", className: "bg-orange-100 text-orange-700" };
  }
  return { label: "Payée, non remboursée", className: "bg-red-100 text-red-700" };
}

// Un avoir utilisé se rattache toujours à l'activité qui en a bénéficié
// (reservation.avoir_utilise, affiché sur sa carte) — le total consommé sur
// le séjour est simplement la somme de ce champ sur toutes les activités.
export function avoirUtiliseTotal(reservations: Reservation[]) {
  return reservations.reduce((s, rr) => s + (Number(rr.avoir_utilise) || 0), 0);
}

// Impact d'un remboursement sur le CA/la marge affichés en Direction — une
// activité qui reste "Confirmée" (jamais annulée) mais a fait l'objet d'un
// remboursement continuait sinon de compter comme vendue à plein tarif,
// argent parti compris. Deux cas très différents en pratique :
//   - "Annulation"/"Problème activité"/"Autre" : un vrai remboursement,
//     l'argent sort réellement de la vente — retiré du CA ET de la marge.
//   - "Dédommagement" : l'activité a bien eu lieu (le CA reste dû), seul le
//     geste commercial coûte quelque chose — et seulement si c'est
//     l'agence qui le paie de sa poche (prise_en_charge) ; si c'est le
//     prestataire qui rembourse l'agence qui reverse au client, l'opération
//     est neutre pour l'agence.
export function remboursementImpact(r: Remboursement): { ca: number; marge: number } {
  const montant = Number(r.montant) || 0;
  if (r.raison === "Dédommagement") {
    return r.prise_en_charge === "agence" ? { ca: 0, marge: -montant } : { ca: 0, marge: 0 };
  }
  return { ca: -montant, marge: -montant };
}

// Une activité annulée sort du total du séjour (et de tout calcul de
// paiement) sans jamais être supprimée — elle reste consultable, juste
// exclue des sommes. Toujours passer les réservations par ici avant de les
// sommer.
// Exception : une activité annulée mais payée avant l'annulation ET jamais
// remboursée (ni remboursement, ni avoir, voir badgeAnnulation ci-dessus —
// "Payée, non remboursée") n'est PAS couverte par ce filtre. L'agence garde
// cet argent définitivement ; voir reservationsAnnuleesGardees ci-dessous,
// à ajouter séparément partout où ça doit compter (total du séjour, CA).
export function reservationsActives(reservations: Reservation[]) {
  return reservations.filter((r) => r.statut_resa !== "Annulée");
}

// Activités annulées mais payées avant l'annulation et jamais remboursées
// (ni remboursement, ni avoir) — l'argent reste chez l'agence, donc doit
// compter comme n'importe quelle activité vendue dans le total du séjour
// et le CA Direction, même si l'activité elle-même n'a plus lieu (vécu :
// dossier Rosen, spa à 30€ "Payée, non remboursée" disparu du total après
// annulation — demande de Mélanie, 2026-12-17). À l'inverse, une activité
// remboursée ou transformée en avoir ne doit jamais compter ici : l'argent
// est reparti ou reste dû sous une autre forme.
export function reservationsAnnuleesGardees(reservations: Reservation[]) {
  return reservations.filter(
    (r) => r.statut_resa === "Annulée" && r.annulation_paye_avant && r.annulation_remb_avoir === ""
  );
}

// Total du séjour = activités actives + annulées gardées — factorisé ici
// pour que les 3 endroits qui calculent ce total (paiementProgress,
// acompteWaitingWarning, soldeRestantSejour) ne divergent jamais entre eux.
export function totalSejourMontant(
  client: Client,
  reservations: Reservation[],
  resaOptions: Record<string, ReservationOption[]>,
  resaTarifs: Record<string, ReservationTarif[]>
) {
  return reservationsActives(reservations)
    .concat(reservationsAnnuleesGardees(reservations))
    .reduce((s, rr) => s + resaTotalMontant(rr, client, resaOptions[rr.id] || [], resaTarifs[rr.id] || []), 0);
}

// Le numéro de chambre se demande à J-1 de la toute première activité du
// client, pas de son arrivée à l'hôtel (client.date_debut) — les deux
// dates divergent dès qu'un client a une première activité un autre jour
// que son arrivée (ou pas encore de réservation du tout), ce qui rendait
// le badge "Numéros de chambre manquants" du tableau de bord non-vide
// alors que la liste réelle (Suivis > Numéros de chambre) restait vide
// (elle utilisait déjà cette bonne règle). Partagé entre les deux pour ne
// plus jamais diverger.
export function firstActivityDateMap(reservations: Reservation[]): Map<string, string> {
  const map = new Map<string, string>();
  reservations.forEach((r) => {
    // Une activité annulée ne compte plus comme la "première activité" —
    // sinon le rappel se déclenche à J-1 d'une activité qui n'a plus lieu.
    if (!r.date_debut || r.statut_resa === "Annulée") return;
    const current = map.get(r.client_id);
    if (!current || r.date_debut < current) map.set(r.client_id, r.date_debut);
  });
  return map;
}

// Une activité encore en Brouillon (prix/détails pas finalisés) ne doit
// jamais compter comme une vente réelle dans le CA/marge côté Direction —
// vécu : "Rapport détaillé", panier moyen par employée et classement
// "Activités les plus rentables" comptaient à tort les Brouillons, gonflant
// artificiellement les chiffres tant qu'une activité n'était pas validée.
// Toujours passer les réservations par ici (jamais reservationsActives)
// avant un calcul de CA/marge/vente.
export function reservationsVendues(reservations: Reservation[]) {
  return reservationsActives(reservations).filter((r) => r.statut_resa === "Confirmée");
}

// reservationsVendues + les annulées gardées (voir
// reservationsAnnuleesGardees) — réservé aux calculs d'argent (CA/marge du
// tableau de bord Direction), jamais à un affichage d'activités (la fiche
// client côté client, ClientPreviewView, doit continuer à n'utiliser que
// reservationsVendues : une activité annulée ne doit jamais réapparaître
// dans "Mon séjour" même si l'agence a gardé l'argent).
export function reservationsPourCA(reservations: Reservation[]) {
  return reservationsVendues(reservations).concat(reservationsAnnuleesGardees(reservations));
}

// Point de collecte du solde (acompte + activité désignée, ou paiement
// intégral "à la première activité") : signale, sur cette activité, le
// montant qui reste à encaisser. Une fois la date de cette activité passée
// sans encaissement, le rappel réapparaît aussi sur la prochaine activité
// réelle du client (chronologiquement, à partir d'aujourd'hui) — sinon il
// devient invisible dès que la carte d'origine glisse dans le passé (vécu
// sur Célia Nichanian : solde resté attaché à un speedboat déjà passé,
// personne ne le revoyait). Seul le montant en € est repris sur la
// prochaine activité — le montant EGP intégral est confirmé à la main pour
// l'activité d'origine, pas transposable telle quelle ailleurs.
export function activitePaiementWarning(
  client: Client,
  r: Reservation,
  reservations: Reservation[],
  resaOptions: Record<string, ReservationOption[]>,
  resaTarifs: Record<string, ReservationTarif[]>,
  etapes: PaiementEtape[] = [],
  paiementsPrevus: PaiementPrevu[] = []
): { amount: number; devise: "€" | "EGP"; amount2?: number; devise2?: "€" | "EGP" } | null {
  // Tranche prévue en nombre libre (voir migration 0155, ClientDetail.tsx)
  // — prioritaire sur tout le reste : c'est un montant explicitement
  // rattaché à CETTE activité précise par l'employée, jamais recalculé.
  // Sans cette branche, le badge "⚠️ X€ to pay to activity" et le bloc
  // équipe Égypte restaient muets dès qu'un séjour utilisait plusieurs
  // tranches au lieu du solde unique classique (vécu : Clélia Malardenti,
  // 825€/1355€ invisibles partout, demande de Mélanie, 2026-10-16).
  const prevuIci = paiementsPrevus.find((p) => p.statut === "en_attente" && p.activite_id === r.id);
  if (prevuIci) {
    return { amount: Number(prevuIci.montant) || 0, devise: prevuIci.mode === "Espèces EGP" ? "EGP" : "€" };
  }
  // Reprise réglée en espèces/CB/EGP/virement : prioritaire sur le solde
  // d'origine, déjà "payé" par ailleurs (règle du solde unique — voir
  // repriseActiviteCible) — affichée avec le même rappel que le point de
  // collecte habituel, "à côté du titre". Le virement rejoint ce groupe
  // (plutôt que le "waiting" PayPal ci-dessous) depuis l'ajout du bouton
  // manuel "Ajouter un paiement à effectuer" (demande de Mélanie) : un
  // virement à venir se rattache toujours à une activité précise, comme un
  // règlement en espèces — seul PayPal reste un rappel "flottant", sans
  // point de collecte physique.
  if (
    Number(client.reprise_montant) > 0 &&
    client.reprise_mode !== "PayPal" &&
    client.reprise_activite_id === r.id
  ) {
    // Mixte €+EGP (reprise_mixte_eur/egp) — même principe que le solde
    // mixte plus bas : répartition figée par l'employée, jamais recalculée,
    // sinon la part EGP due sur cette reprise disparaissait du rappel.
    if (client.reprise_mode === "Modes différents") {
      return {
        amount: client.reprise_mixte_eur,
        devise: "€",
        amount2: client.reprise_mixte_egp,
        devise2: "EGP",
      };
    }
    return {
      amount: Number(client.reprise_montant) || 0,
      devise: client.reprise_mode === "Espèces EGP" ? "EGP" : "€",
    };
  }
  if (client.solde_paye) return null;
  if (!client.solde_activite_id) return null;
  const estCollecte = r.id === client.solde_activite_id;
  if (estCollecte && client.paiement_integral_mode === "activite_egp") {
    // Montant confirmé (et ajustable) par l'employée via la fenêtre de
    // conversion — jamais recalculé silencieusement à l'affichage.
    return { amount: client.egp_montant, devise: "EGP" };
  }
  if (estCollecte && client.paiement_integral_mode === "activite_mixte") {
    // Même principe que activite_egp ci-dessus : répartition €/EGP figée
    // par l'employée (mixteModal dans PaiementResteFlow.tsx), jamais
    // recalculée. Sans cette branche, le mode mixte retombait dans le
    // calcul générique tout-€ plus bas, qui ignore la part EGP — l'équipe
    // sur le terrain ne savait alors pas qu'une partie était due en EGP.
    return {
      amount: client.solde_mixte_eur,
      devise: "€",
      amount2: client.solde_mixte_egp,
      devise2: "EGP",
    };
  }
  if (!estCollecte) {
    if (client.paiement_integral_mode === "activite_egp") return null;
    if (client.paiement_integral_mode === "activite_mixte") return null;
    const collecte = reservations.find((rr) => rr.id === client.solde_activite_id);
    const collecteDepassee = !!collecte?.date_debut && collecte.date_debut < todayStr();
    if (!collecteDepassee) return null;
    const prochaine = [...reservationsActives(reservations)]
      .filter((rr) => rr.date_debut && rr.date_debut >= todayStr())
      .sort((a, b) => (a.date_debut || "").localeCompare(b.date_debut || ""))[0];
    if (!prochaine || prochaine.id !== r.id) return null;
  }
  const totalSejour = totalSejourMontant(client, reservations, resaOptions, resaTarifs);
  const acompte = client.acompte_valide ? Number(client.acompte_montant) || 0 : 0;
  // Un avoir consommé réduit le montant restant dû pour tout le séjour, où
  // qu'il soit collecté (règle du solde unique par séjour) — jamais un
  // deuxième "solde" par activité. Les étapes de paiement libres (acompte
  // → solde) réduisent ce même montant restant, pour la même raison.
  const etapesSum = etapes.reduce((s, e) => s + (Number(e.montant) || 0), 0);
  // Une tranche prévue sur une AUTRE activité (voir prevuIci tout en haut)
  // est de l'argent déjà "réservé" ailleurs dans le séjour, pas encore
  // payé mais déjà affiché sur sa propre carte — sans la soustraire ici,
  // le rappel générique affiché sur l'activité de collecte du solde
  // double-compte cet argent (vécu : dossier Aurélie Priem, 115€ de
  // tranche plongée encore inclus dans le total affiché au Caire, demande
  // de Mélanie, 2026-12-18).
  const tranchesPrevuesAilleurs = paiementsPrevus
    .filter((p) => p.statut === "en_attente" && p.activite_id !== r.id)
    .reduce((s, p) => s + (Number(p.montant) || 0), 0);
  const amount = Math.max(
    totalSejour -
      acompte -
      etapesSum -
      avoirUtiliseTotal(reservationsActives(reservations)) -
      tranchesPrevuesAilleurs,
    0
  );
  return { amount, devise: "€" };
}

// Texte "montant devise" (ou "montant devise + montant2 devise2" pour un
// règlement mixte) à afficher pour un activitePaiementWarning — factorisé
// ici pour que les 5 endroits qui l'affichent (ItineraryView, PlanningCards,
// SuivisRows, RecapMoisView...) ne dupliquent jamais la logique du cas
// mixte €+EGP et ne l'oublient donc plus une deuxième fois.
export function paiementWarningLabel(
  w: { amount: number; devise: "€" | "EGP"; amount2?: number; devise2?: "€" | "EGP" },
  euros: (n: number) => string
): string {
  const base = `${euros(w.amount)} ${w.devise}`;
  return w.amount2 != null ? `${base} + ${euros(w.amount2)} ${w.devise2}` : base;
}

// Acompte pas encore encaissé : signalé sur la toute première activité
// (chronologiquement), tant qu'il n'a pas été marqué encaissé.
export function acompteWaitingWarning(
  client: Client,
  r: Reservation,
  reservations: Reservation[],
  resaOptions?: Record<string, ReservationOption[]>,
  resaTarifs?: Record<string, ReservationTarif[]>
): { montant: number; mode: string } | null {
  // Reprise réglée en PayPal : affichée sur la prochaine activité à venir
  // (voir repriseActiviteCible), avec le même rappel "waiting" que l'acompte
  // — prioritaire sur le solde d'origine, déjà "payé" ailleurs. Le virement
  // n'est plus dans ce groupe (voir activitePaiementWarning) : il rejoint
  // désormais le rappel "à payer à l'activité", pas ce rappel "flottant".
  if (Number(client.reprise_montant) > 0 && client.reprise_mode === "PayPal") {
    const cible = repriseActiviteCible(client, reservations);
    if (cible?.id === r.id) return { montant: Number(client.reprise_montant) || 0, mode: client.reprise_mode };
  }
  // Paiement intégral choisi en PayPal/virement/CB (mode + date déjà
  // renseignés, solde_rdv_valide) mais pas encore réellement marqué
  // encaissé — jusqu'ici seul l'acompte affichait ce rappel "waiting", un
  // séjour payé en intégral par ces 3 modes n'avait ce rappel nulle part
  // (demande de Mélanie, 2026-10-12).
  if (
    client.paiement_type === "integral" &&
    client.solde_rdv_valide &&
    !client.solde_paye &&
    ["PayPal", "Virement bancaire", "Carte bleue"].includes(client.solde_mode) &&
    resaOptions &&
    resaTarifs
  ) {
    const sortedIntegral = reservationsActives(reservations)
      .filter((rr) => rr.date_debut)
      .sort((a, b) => (a.date_debut || "").localeCompare(b.date_debut || ""));
    if (sortedIntegral.length > 0 && sortedIntegral[0].id === r.id) {
      const montant = totalSejourMontant(client, reservations, resaOptions, resaTarifs);
      return { montant, mode: client.solde_mode };
    }
  }
  if (client.paiement_type !== "acompte") return null;
  if (!client.acompte_valide || client.acompte_paye) return null;
  // reservationsActives() : sinon la toute première activité du séjour,
  // une fois annulée, gardait ce rappel accroché sur une carte morte — plus
  // affiché nulle part côté client tant qu'une deuxième activité (active,
  // elle) ne devenait pas la plus proche à son tour.
  const sorted = reservationsActives(reservations)
    .filter((rr) => rr.date_debut)
    .sort((a, b) => (a.date_debut || "").localeCompare(b.date_debut || ""));
  if (sorted.length === 0 || sorted[0].id !== r.id) return null;
  return { montant: client.acompte_montant, mode: client.acompte_mode };
}

// Le "moment" (matin / après-midi / journée) ne veut rien dire pour les
// activités spa/massage (remplacé par un horaire précis, voir
// horaire_souhaite) ni pour le speedboat sunset (l'heure est déjà fixée par
// le nom de l'activité) — dans ces deux cas on ne l'affiche jamais.
export function hideMoment(nomActivite: string, horaireSouhaite: string) {
  if (horaireSouhaite) return true;
  return isSpeedboatSunset(nomActivite);
}

// Le créneau (matin / après-midi / coucher de soleil, cheval-chameau) ou le
// moment (matin / après-midi, speedboat...) affiché à côté du titre de la
// carte — un seul des deux est jamais renseigné selon le type d'activité.
export function momentBadge(r: Reservation) {
  // "Journée" est une formule fixe (jamais un vrai choix laissé à
  // l'employée) — inutile de l'afficher, ça n'apporte aucune info.
  const value =
    r.creneau && r.creneau !== "Journée"
      ? r.creneau
      : r.moment && r.moment !== "Journée" && !hideMoment(r.nom_activite, r.horaire_souhaite)
        ? r.moment
        : "";
  // Déjà répété dans le titre (ex. "Safari quad au coucher du soleil") —
  // pas besoin du badge en plus.
  if (value && (r.nom_activite || "").toLowerCase().includes(value.toLowerCase())) return "";
  return value;
}

// Badge "🎁 Offerte" / "− 20 €" à afficher à côté du titre d'une activité
// réduite/offerte — une seule fonction partagée pour que la fiche client et
// la vue Réservations affichent toujours exactement la même chose.
// Plafonné au total réel (resaBrutMontant) comme resaTotalMontant le fait
// déjà — sinon, un participant retiré ou une option supprimée après coup
// pouvait faire chuter le total facturé à 0€ tout en laissant le badge
// afficher l'ancien montant de réduction, plus gros que le total lui-même.
export function reductionBadge(
  r: Reservation,
  client: Client,
  options: ReservationOption[] = [],
  tarifs: ReservationTarif[] = []
): string {
  if (r.activite_offerte) return "🎁 Offerte";
  const montant = Math.min(Math.max(Number(r.reduction_montant) || 0, 0), resaBrutMontant(r, client, options, tarifs));
  if (montant > 0) return `− ${fmtEuros(montant)} €`;
  return "";
}

// Badge "Option : X" / "Options : X + Y" à côté du titre — reprend
// uniquement le nom court de chaque option choisie (jamais son descriptif),
// partagé entre fiche client et vue Réservations.
// Une option de croisière (Montgolfière, Abu Simbel, transfert) dont la
// carte séparée liée a été annulée reste affichée dans ce badge — sinon
// elle semblerait avoir disparu du tout — mais avec "(annulée)" à côté,
// pour ne pas laisser croire qu'elle est toujours prévue.
export function optionsBadge(
  options: ReservationOption[],
  allReservations: Reservation[] = [],
  parentReservationId?: string
): string {
  const noms = options
    .map((o) => {
      const nom = o.nom.trim();
      if (!nom) return "";
      const carte =
        parentReservationId &&
        allReservations.find(
          (rr) => rr.parent_reservation_id === parentReservationId && rr.nom_activite === nom
        );
      return carte && carte.statut_resa === "Annulée"
        ? `${nom} ${fmtAnnulationSuffix(carte.annulation_date, carte.annulation_heure)}`
        : nom;
    })
    .filter(Boolean);
  if (noms.length === 0) return "";
  return `${noms.length > 1 ? "Options" : "Option"} : ${noms.join(" + ")}`;
}

// Une activité sur plusieurs jours (ex. croisière) reste triée/affichée à sa
// date de DÉBUT dans toutes les vues Réservations, même les jours suivants —
// sans ce badge, elle se confond avec une activité qui commencerait
// aujourd'hui alors qu'elle est en réalité déjà en cours depuis un moment.
export function enCoursBadge(r: Reservation): string {
  if (!r.date_debut || !r.date_fin || r.date_fin === r.date_debut) return "";
  const today = todayStr();
  if (today <= r.date_debut || today > r.date_fin) return "";
  return `📍 Toujours en cours (jusqu'au ${fmtDateFr(r.date_fin)})`;
}

// Repère en un coup d'œil, dans la fiche client (section "Activités
// réservées" uniquement — pas les autres vues), où le client se trouve
// aujourd'hui : le jour même d'une activité (simple ou premier jour d'un
// séjour de plusieurs jours). Jamais en double avec enCoursBadge : ce
// dernier prend le relais dès le lendemain et jusqu'à la fin du séjour.
export function activiteEnCoursAujourdhui(r: Reservation): boolean {
  if (enCoursBadge(r)) return false;
  return !!r.date_debut && r.date_debut === todayStr();
}

// Croisières au fil du Nil : seule activité dont certaines options ont lieu
// à une date différente de l'activité elle-même (Montgolfière, Abu Simbel,
// transfert retour) — chacune devient sa propre carte, à la bonne date.
export function isCroisiere(nom: string): boolean {
  return (nom || "").toLowerCase().includes("croisière au fil du nil");
}

// Villes de destination lointaines : le client y séjourne ou y excursionne
// pour son propre compte, ce n'est jamais un aller-retour facturé depuis
// Hurghada — donc jamais de taxe de transfert, même si l'hôtel du client y
// est situé (contrairement à un hôtel proche mais hors de la bande Hurghada
// comme Sahl Hasheesh, Makadi, El Gouna, Soma Bay, Safaga, El Qoseir…).
export const VILLES_SANS_TAXE_TRANSFERT = ["Le Caire", "Louxor", "Siwa", "Alexandrie", "Assouan", "Marsa Alam"];

// Séjours de plusieurs jours où le client est déjà sur place (Le Caire,
// Louxor, croisière, Siwa) ou n'implique pas de trajet depuis Hurghada
// (Abu Simbel/Assouan) — aucune taxe de transfert ne s'applique, jamais à
// saisir à la main pour ces activités-là.
// Les deux circuits « & Mer Rouge » se terminent par trois sorties au
// départ de Hurghada (quad, Maison des dauphins, Orange Bay ou Paradise).
// Les étapes Le Caire / Louxor / Assouan ne partent pas d'ici et ne
// portent aucune taxe, mais ces trois sorties-là partent bien de l'hôtel
// de fin de séjour : si cet hôtel est en zone taxée, la taxe se compte
// trois fois (règle de Mélanie, 2026-12-21).
export const SORTIES_HURGHADA_DU_CIRCUIT = 3;

export function estCircuitMerRouge(nom: string): boolean {
  const n = (nom || "").toLowerCase();
  return n.startsWith("circuit") && n.includes("mer rouge");
}

// 3 pour un circuit, 1 partout ailleurs : combien de fois la taxe de
// transfert de la zone s'applique à cette activité.
export function sortiesTaxees(nom: string): number {
  return estCircuitMerRouge(nom) ? SORTIES_HURGHADA_DU_CIRCUIT : 1;
}

export function noTaxeTransfert(nom: string): boolean {
  const n = (nom || "").toLowerCase();
  // Un circuit n'est jamais exonéré, même quand son nom contient
  // « Assouan » (Merveilles d'Égypte) : voir sortiesTaxees ci-dessus.
  if (estCircuitMerRouge(n)) return false;
  return (
    n.includes("déjà sur place") ||
    isCroisiere(n) ||
    n.includes("siwa") ||
    n.includes("abu simbel") ||
    n.includes("assouan")
  );
}

// Vrai quand l'hôtel du client est hors Hurghada, que l'activité est
// concernée par une taxe de transfert (voir noTaxeTransfert /
// isAeroportTransfertHorsHurghada), que le mode "Taxe de transfert" a bien
// été choisi (transfert_inclus=false) mais que le montant est resté à 0€ —
// c'est-à-dire jamais réellement saisi. Sert à alerter visuellement sur la
// carte plutôt que de laisser un 0€ silencieux (vécu avec un client à Sahl
// Hasheesh où la taxe n'a jamais été ajoutée).
export function taxeTransfertManquante(r: Reservation, hotelHorsHurghada?: boolean, hotelVille?: string): boolean {
  if (!hotelHorsHurghada) return false;
  // L'hôtel est lui-même dans une des villes lointaines (Louxor, Le Caire,
  // Assouan...) : le client y séjourne sur place, ce n'est jamais un
  // aller-retour facturé depuis Hurghada — même règle que noTaxeTransfert
  // sur le nom de l'activité, mais ici sur la ville de l'hôtel (vécu :
  // "Taxe de transfert manquante" affiché à tort pour un hôtel à Louxor).
  if (hotelVille && VILLES_SANS_TAXE_TRANSFERT.includes(hotelVille)) return false;
  if (noTaxeTransfert(r.nom_activite)) return false;
  if (isAeroportTransfertHorsHurghada(r.nom_activite)) return false;
  // Un transfert déjà tarifé par zone (zone_transfert rempli — ex.
  // transfert aéroport Sahl Hasheesh/Makadi...) inclut déjà le supplément
  // lié à l'éloignement de Hurghada dans son prix : jamais de taxe de
  // transfert en plus, sinon ça fait doublon avec ce supplément (demande de
  // Mélanie du 2026-10-12).
  if (r.zone_transfert) return false;
  // Ne se fie plus à transfert_inclus seul : cette activité a pu être créée
  // avant que l'hôtel soit répertorié (transfert_inclus vaut alors "true"
  // par défaut faute de savoir que l'hôtel est hors Hurghada) et rester
  // figée à ce mauvais réglage même une fois l'hôtel ajouté — vécu sur un
  // pack ajouté avant que "The V luxury Sahl Hasheesh" soit répertorié. Un
  // montant à 0€ pour un hôtel hors Hurghada est toujours suspect, que
  // "Transfert inclus" ait été coché ou non.
  return (Number(r.transfert_montant) || 0) <= 0;
}

export type CroisiereSens = "louxor_assouan" | "assouan_louxor";

export function croisiereSens(nom: string): CroisiereSens | null {
  const n = (nom || "").toLowerCase();
  if (n.includes("louxor vers assouan")) return "louxor_assouan";
  if (n.includes("assouan vers louxor")) return "assouan_louxor";
  return null;
}

// Jour de croisière (1 = jour de départ) où a lieu chaque option — d'après
// l'itinéraire réel communiqué par l'agence, différent selon le sens.
export const CROISIERE_OPTION_NOMS = ["Montgolfière", "Abu Simbel", "Transfert Assouan - Hurghada", "Transfert Assouan - Louxor"];

const CROISIERE_OPTION_JOURS: Record<CroisiereSens, Record<string, number>> = {
  louxor_assouan: { Montgolfière: 2, "Abu Simbel": 4, "Transfert Assouan - Hurghada": 5 },
  assouan_louxor: {
    Montgolfière: 4,
    "Abu Simbel": 2,
    "Transfert Assouan - Hurghada": 4,
    "Transfert Assouan - Louxor": 4,
  },
};

// Date proposée (à faire valider par la conseillère) pour la carte séparée
// d'une option de croisière — null si le sens ou le jour est inconnu, ou si
// la croisière n'a pas encore de date de début.
export function croisiereOptionDateProposee(croisiereNom: string, dateDebut: string | null, optionNom: string) {
  if (!dateDebut) return null;
  const sens = croisiereSens(croisiereNom);
  if (!sens) return null;
  const jour = CROISIERE_OPTION_JOURS[sens][optionNom];
  if (!jour) return null;
  return addDays(dateDebut, jour - 1);
}

// Tarifs de la carte séparée créée pour chaque option de croisière — repris
// du catalogue (fiches "Vol en Montgolfière (Louxor)", "Abu Simbel –
// Excursion d'une journée en privatif (depuis Assouan)" à 120€/60€, et les
// transferts privatifs, en forfait fixe quel que soit le nombre de
// personnes — jamais multiplié par un nombre de participants).
// catalogue_item_id pointe vers la vraie fiche catalogue correspondante —
// nécessaire pour que la carte séparée hérite correctement de ses propres
// règles (ex. vérification hébergement Assouan pour Abu Simbel/transferts).
export const CROISIERE_OPTION_PRICING: Record<string, Partial<Reservation>> = {
  Montgolfière: {
    tarif_mode: "personne",
    pu_adulte: 80,
    pu_enfant: 80,
    catalogue_item_id: "092814a3-fedd-454e-9709-ca1f01165170",
  },
  "Abu Simbel": {
    tarif_mode: "personne",
    pu_adulte: 120,
    pu_enfant: 60,
    catalogue_item_id: "bc267a50-f40b-40ff-a7b2-633d756e364e",
  },
  "Transfert Assouan - Hurghada": {
    tarif_mode: "groupe",
    prix_groupe_base: 180,
    catalogue_item_id: "ebdab078-bec9-44b9-8e7f-88c20ca82922",
  },
  "Transfert Assouan - Louxor": {
    tarif_mode: "groupe",
    prix_groupe_base: 140,
    catalogue_item_id: "01e22dd6-0aa1-444a-a245-e33684d892aa",
  },
};

// N° de vol / horaire d'arrivée du client (transferts aéroport) — affiché
// juste à côté du titre, pas seulement dans le détail, pour que l'équipe
// voie l'info sans ouvrir la fiche.
export function volBadge(r: Reservation) {
  if (!r.numero_vol.trim() && !r.horaire_vol.trim()) return "";
  return `✈ ${[r.numero_vol.trim(), r.horaire_vol.trim()].filter(Boolean).join(" · ")}`;
}

// Pointure(s) des clients (activités tortues, palmes fournies) — affichée
// juste à côté du titre pour la même raison que volBadge ci-dessus.
export function pointureBadge(r: Reservation) {
  if (!r.pointure.trim()) return "";
  return `👟 ${r.pointure.trim()}`;
}

// Signale qu'une activité fait partie d'un Pack — pour que l'équipe
// comprenne pourquoi son prix est réduit par rapport au tarif catalogue
// normal, même en consultant cette carte isolément.
export function packBadge(r: Reservation) {
  if (!r.pack_id || !r.pack_nom.trim()) return "";
  return `Pack : ${r.pack_nom.trim()}`;
}

// Certaines activités coûtent réellement trop cher à l'agence pour se
// contenter d'une part au prorata du prix pack (ex. le transport pour
// Louxor) — demande explicite de Mélanie le 07/09/2026 : un prix plancher
// fixe pour ces activités précises, quel que soit le pack où elles
// apparaissent (Pack Détente et Pack Exploration partagent Louxor en
// mini-bus et Orange Bay). Le reste du prix pack (jamais négatif) continue
// d'être réparti au prorata entre les activités choisies qui n'ont pas de
// prix fixe.
// Repris le 08/09/2026 avec les vrais montants donnés par Mélanie (les
// anciens prix planchers — Louxor 160€, Orange Bay 50€, Spa 40€ — étaient
// trop élevés : dès que "Louxor en mini-bus" était choisi dans Pack
// Exploration ou Pack Détente, son prix plancher dépassait à lui seul le
// prix du pack entier, faisant retomber le budget des autres activités à
// 0€ et le total facturé bien au-dessus du prix annoncé). Toutes les
// activités utilisées dans un pack ont maintenant un prix fixe (plus de
// prorata en pratique), donc plus aucune combinaison ne peut dépasser le
// prix du pack de plus de quelques euros.
// Exporté pour AddPackModal.tsx : le prix enfant proposé ici n'est qu'une
// suggestion pré-remplie — l'employée doit toujours la valider (ou
// l'ajuster) elle-même à l'ajout du pack quand des enfants sont présents,
// jamais appliquée en silence (demande de Mélanie le 07/09/2026).
export const PACK_PRIX_FIXE: Record<string, { pu_adulte: number; pu_enfant: number }> = {
  "Le Caire en mini-bus": { pu_adulte: 80, pu_enfant: 40 },
  "Louxor en mini-bus": { pu_adulte: 80, pu_enfant: 40 },
  "Maison des dauphins": { pu_adulte: 22.5, pu_enfant: 11.25 },
  "Orange Bay": { pu_adulte: 25, pu_enfant: 12.5 },
  "Paradise Island (côté Hula Hula)": { pu_adulte: 25, pu_enfant: 12.5 },
  "Safari quad & dîner spectacle": { pu_adulte: 22.5, pu_enfant: 11.25 },
  "Grand Safari Bédouin": { pu_adulte: 25, pu_enfant: 12.5 },
  "Spa/Massage": { pu_adulte: 20, pu_enfant: 10 },
  "Mahmya Island": { pu_adulte: 80, pu_enfant: 40 },
  "Seascope": { pu_adulte: 15, pu_enfant: 7.5 },
  "Spectacle dauphins (Dolphin World)": { pu_adulte: 15, pu_enfant: 7.5 },
  "Mini Egypt": { pu_adulte: 25, pu_enfant: 12.5 },
};

// Répartit le prix du pack (prix_adulte/prix_enfant) sur chaque activité
// choisie, au prorata de son prix catalogue normal — jamais un prix à 0€
// caché sur certaines cartes : si le client annule une des activités, seule
// sa part disparaît du total, exactement comme une réservation normale.
// Repli en parts égales si la somme des prix catalogue normaux est nulle
// (ex. items sans prix catalogue renseigné). Les activités listées dans
// PACK_PRIX_FIXE ci-dessus sortent de ce calcul : leur prix est fixe, le
// prorata ne porte que sur le reste du budget pack et le reste des
// activités choisies.
export function packSlotPrix(
  pack: Pack,
  itemsChoisis: CatalogueItem[]
): { itemId: string; pu_adulte: number; pu_enfant: number }[] {
  const itemsFixes = itemsChoisis.filter((i) => PACK_PRIX_FIXE[i.nom]);
  const itemsProrata = itemsChoisis.filter((i) => !PACK_PRIX_FIXE[i.nom]);
  const sommeFixeAdulte = itemsFixes.reduce((s, i) => s + PACK_PRIX_FIXE[i.nom].pu_adulte, 0);
  const sommeFixeEnfant = itemsFixes.reduce((s, i) => s + PACK_PRIX_FIXE[i.nom].pu_enfant, 0);
  const budgetAdulte = Math.max(pack.prix_adulte - sommeFixeAdulte, 0);
  const budgetEnfant = Math.max(pack.prix_enfant - sommeFixeEnfant, 0);
  const sommeAdulte = itemsProrata.reduce((s, i) => s + (Number(i.pu_adulte) || 0), 0);
  const sommeEnfant = itemsProrata.reduce((s, i) => s + (Number(i.pu_enfant) || 0), 0);
  const n = itemsProrata.length || 1;
  return itemsChoisis.map((item) => {
    const prixFixe = PACK_PRIX_FIXE[item.nom];
    if (prixFixe) {
      return { itemId: item.id, pu_adulte: prixFixe.pu_adulte, pu_enfant: prixFixe.pu_enfant };
    }
    const pu_adulte =
      sommeAdulte > 0
        ? (budgetAdulte * (Number(item.pu_adulte) || 0)) / sommeAdulte
        : budgetAdulte / n;
    const pu_enfant =
      sommeEnfant > 0
        ? (budgetEnfant * (Number(item.pu_enfant) || 0)) / sommeEnfant
        : budgetEnfant / n;
    return {
      itemId: item.id,
      pu_adulte: Math.round(pu_adulte * 100) / 100,
      pu_enfant: Math.round(pu_enfant * 100) / 100,
    };
  });
}

// Champs requis pas encore remplis pour cette activité — logique partagée
// entre ReservationCard (bloque "Valider") et le tableau de bord/Suivis
// (liste "Activités en attente de validation"), pour ne jamais diverger.
export function missingChampsFor(
  r: Reservation,
  catalogueItem: CatalogueItem | undefined,
  assouanVerification?: AssouanVerification | null
): string[] {
  const champsRequis = catalogueItem?.champs_requis_liste || [];
  const nomPourDetection = catalogueItem?.nom || r.nom_activite;
  const ileType = speedboatIleType(nomPourDetection);
  const needsMoment = needsMomentSpeedboat(nomPourDetection);
  const missingChamps: string[] = [];
  if (ileType && !r.ile_selectionnee) missingChamps.push("Île");
  if (needsMoment && !r.moment) missingChamps.push("Moment (matin / après-midi)");
  if (champsRequis.includes("Pointure") && !r.pointure.trim()) missingChamps.push("Pointure");
  if (champsRequis.includes("Créneau (matin / après-midi / coucher de soleil)") && !r.creneau) {
    missingChamps.push("Créneau");
  }
  if (
    champsRequis.includes("Conducteurs & passagers") &&
    (r.nb_conducteurs == null || r.nb_passagers == null)
  ) {
    missingChamps.push("Conducteurs & passagers");
  }
  if (
    champsRequis.includes("Vol & horaire") &&
    (!r.numero_vol.trim() || !r.horaire_vol.trim() || !r.photo_vol_path)
  ) {
    missingChamps.push("Vol & horaire");
  }
  if (champsRequis.includes(CHAMP_SITE_VISITE_CAIRE) && !r.site_caire) {
    missingChamps.push("Site visité");
  }
  const champsRequisPersonnalises = champsRequis.filter(
    (c) => !(CHAMPS_REQUIS_PRESETS as readonly string[]).includes(c)
  );
  champsRequisPersonnalises.forEach((c) => {
    if (!(r.champs_requis_coches || []).includes(c)) missingChamps.push(c);
  });
  if (catalogueItem?.necessite_verif_hebergement_assouan && assouanVerification?.statut !== "validee") {
    missingChamps.push("Vérification hébergement Assouan (Sylvie)");
  }
  return missingChamps;
}

// Comme missingChampsFor, mais élargi pour la liste "Activités en attente
// de validation" du Manager : une activité peut rester en Brouillon même
// sans aucun champ requis manquant (ex. date jamais choisie, tarif resté à
// 0€) — Sylvie doit voir la vraie raison plutôt qu'un message générique
// dans le plus de cas possible.
export function activiteEnAttenteRaisons(
  r: Reservation,
  catalogueItem: CatalogueItem | undefined,
  assouanVerification?: AssouanVerification | null
): string[] {
  const raisons = missingChampsFor(r, catalogueItem, assouanVerification);
  if (!r.date_debut) raisons.push("Date pas encore choisie");
  const tarifVide =
    r.tarif_mode === "groupe"
      ? r.prix_groupe_base === 0
      : r.pu_adulte === 0 && r.pu_enfant === 0;
  if (tarifVide) raisons.push("Tarif pas encore renseigné");
  return raisons;
}

// Les deux cas qui déclenchent une escalade "bus_escalations" (même table
// pour les deux, distingués seulement par le nom de l'activité — voir
// AddActivityWizard.tsx) : le client insiste pour le bus au lieu du
// mini-bus recommandé, ou pour le Grand Safari Bédouin malgré un groupe
// 100% adultes (pensé pour les familles). Exportées ici pour que
// BusEscalationCenter/ManagerView affichent le bon texte selon le cas.
export function isDiscouragedBusActivity(nom: string) {
  const n = (nom || "").toLowerCase();
  return (n.includes("caire") || n.includes("louxor")) && n.includes("bus") && !n.includes("mini");
}

// Le Caire : on ne vend normalement plus ce transfert (voir HELP) — avant
// de laisser l'ajouter, on avertit et on demande de vérifier avec Hossam ou
// de le vendre à 30€ minimum au lieu des 20€ catalogue.
export function isCaireAeroportTransfert(nom: string) {
  const n = (nom || "").toLowerCase();
  return n.includes("transfert") && n.includes("aéroport") && n.includes("caire");
}

export function isPlongee(nom: string) {
  return (nom || "").toLowerCase().includes("plongée");
}

// Sorties en mer soumises à la taxe gouvernementale d'accès aux réserves
// naturelles de la mer Rouge (5$/pers./sortie, en espèces à bord) depuis le
// 1er janvier 2027 — îles, speedboats, catamarans, yacht, plongée,
// snorkeling, Seascope, tortues, parachute (tiré depuis un bateau). Liste
// confirmée par Mélanie, 2026-12-31 (déduite du tag catalogue "Activités en
// mer") — jamais le désert, Louxor/Caire/Assouan, spa, city tour.
export function isSortieEnMer(nom: string) {
  const n = deaccent((nom || "").toLowerCase());
  return [
    "orange bay",
    "paradise island",
    "bianca",
    "eden island",
    "ozirea",
    "mahmya",
    "maison des dauphins",
    "parachute ascensionnel",
    "seascope",
    "speedboat",
    "catamaran",
    "yacht",
    "plongee",
    "tortues marsa alam",
    // Déjà couvertes par "speedboat" dans le catalogue actuel (ex.
    // "Speedboat privé 4h - Pêche et snorkeling") — motifs indépendants
    // ajoutés en plus pour couvrir une future fiche "Pêche en mer" ou
    // "Snorkeling" qui n'aurait pas "speedboat" dans son nom (demande de
    // Mélanie, 2026-12-31 — revue complète du catalogue, aucune autre
    // activité en mer non détectée trouvée ; les croisières sur le Nil et
    // la Felouque d'Assouan restent exclues, ce n'est pas la mer Rouge).
    "peche",
    "snorkeling",
  ].some((motif) => n.includes(motif));
}

export function isFamilySafariBedouin(nom: string) {
  const n = (nom || "").toLowerCase();
  return n.includes("safari") && n.includes("bédouin");
}

// Villes utilisées dans les noms catalogue de transferts privatifs (ex.
// "Transfert privatif Hurghada - Louxor") — sert à retrouver la 2e ville
// même quand le nom continue après (ex. "... Louxor avec arrêts Edfou et
// Kom Ombo") : on prend la ville connue la plus longue en préfixe du reste,
// jamais tout ce qui suit le tiret.
const VILLES_TRANSFERT_CONNUES = [
  "Le Caire",
  "Hurghada",
  "Louxor",
  "Assouan",
  "Marsa Alam",
  "Sahl Hasheesh",
  "Makadi",
  "El Gouna",
  "Safaga",
].sort((a, b) => b.length - a.length);

// Extrait les deux villes d'un transfert privatif déjà résolu (titre
// concret de la réservation, ex. "Transfert privatif Louxor - Hurghada" —
// pas le nom générique catalogue qui peut contenir les deux sens). Sert au
// bloc équipe Égypte pour afficher l'hôtel de départ ET d'arrivée plutôt
// qu'un seul "Hotel :" résolu par date, qui retombe sur le mauvais hôtel
// le jour même du transfert (convention "déjà arrivé au nouvel hôtel" de
// hotelPourDate, pensée pour les activités classiques, pas pour le
// transfert qui relie justement les deux étapes).
export function transfertPrivatifVilles(nom: string): { depart: string; arrivee: string } | null {
  const match = (nom || "").match(/^Transfert privatif (.+)$/);
  if (!match) return null;
  const reste = match[1];
  const dashIdx = reste.indexOf(" - ");
  if (dashIdx === -1) return null;
  const villeA = reste.slice(0, dashIdx).trim();
  const apres = reste.slice(dashIdx + 3);
  const villeB = VILLES_TRANSFERT_CONNUES.find((v) => apres.startsWith(v));
  if (!villeA || !villeB) return null;
  return { depart: villeA, arrivee: villeB };
}

export type SensTransfertOption = { value: string; label: string; titre: string };

// Les transferts aéroport et privatifs peuvent se faire dans les deux sens
// (ex. aéroport → hôtel ou hôtel → aéroport ; Hurghada → Louxor ou l'inverse)
// — on demande le sens dès la sélection dans le catalogue et le titre
// affiché est mis à jour en conséquence. Retourne un tableau vide si le nom
// ne correspond à aucun des deux formats.
export function transfertSensOptions(nomCatalogue: string): SensTransfertOption[] {
  const aeroport = nomCatalogue.match(/^Transfert aéroport - (.+)$/);
  if (aeroport) {
    const ville = aeroport[1];
    return [
      {
        value: "aeroport_hotel",
        label: "Aéroport → Hôtel",
        titre: `Transfert aéroport ${ville} - hôtel (Aéroport → Hôtel)`,
      },
      {
        value: "hotel_aeroport",
        label: "Hôtel → Aéroport",
        titre: `Transfert hôtel ${ville} - aéroport (Hôtel → Aéroport)`,
      },
    ];
  }

  // "Louxor 1 jour visites & 1 jour Montgolfière" / "Louxor 2 jours
  // Montgolfière" (depuis Louxor et transfert vers Hurghada) — existent
  // parfois dans l'autre sens (client basé à Hurghada, transféré vers
  // Louxor pour l'activité, qui y reste ensuite — pas d'aller-retour vers
  // Hurghada, à ne pas confondre avec la variante catalogue séparée
  // "aller-retour Hurghada"). Demande de Mélanie, 2026-10-18.
  const louxorMontgolfiere = nomCatalogue.match(
    /^(Louxor (?:1 jour visites & 1 jour|2 jours) Montgolfière) \(depuis Louxor et transfert vers Hurghada\)$/
  );
  if (louxorMontgolfiere) {
    const base = louxorMontgolfiere[1];
    return [
      {
        value: "depuis_louxor",
        label: "Louxor",
        titre: `${base} (depuis Louxor et transfert vers Hurghada)`,
      },
      {
        value: "depuis_hurghada",
        label: "Hurghada",
        titre: `${base} (depuis Hurghada — reste à Louxor)`,
      },
    ];
  }

  const privatif = nomCatalogue.match(/^Transfert privatif (.+)$/);
  if (privatif) {
    const reste = privatif[1];
    const dashIdx = reste.indexOf(" - ");
    if (dashIdx === -1) return [];
    const villeA = reste.slice(0, dashIdx).trim();
    const apres = reste.slice(dashIdx + 3);
    const villeB = VILLES_TRANSFERT_CONNUES.find((v) => apres.startsWith(v));
    if (!villeA || !villeB) return [];
    const suffixe = apres.slice(villeB.length).trim();
    const suffixeStr = suffixe ? ` ${suffixe}` : "";
    return [
      {
        value: "direct",
        label: `${villeA} → ${villeB}`,
        titre: `Transfert privatif ${villeA} - ${villeB}${suffixeStr}`,
      },
      {
        value: "inverse",
        label: `${villeB} → ${villeA}`,
        titre: `Transfert privatif ${villeB} - ${villeA}${suffixeStr}`,
      },
    ];
  }

  return [];
}

// Le Caire, Louxor et Assouan sont hors de la région Hurghada — un transfert
// aéroport vers l'une de ces villes ne peut donc jamais avoir de "taxe de
// transfert région Hurghada" (concept lié à l'hôtel du CLIENT, sans rapport
// avec l'activité elle-même) : le message "cet hôtel est bien/n'est pas sur
// Hurghada" n'a pas de sens pour ces 3 activités et induit en erreur.
export function isAeroportTransfertHorsHurghada(nomActivite: string) {
  const n = (nomActivite || "").toLowerCase();
  if (!n.startsWith("transfert aéroport") && !n.startsWith("transfert hôtel")) return false;
  return n.includes("caire") || n.includes("louxor") || n.includes("assouan");
}

// Certaines activités catalogue durent plusieurs jours consécutifs (Le
// Caire/Louxor 2 jours, Montgolfière 2 jours, Siwa 2 ou 3 jours, croisières
// 4 ou 5 jours...) — le nom catalogue suffit à déduire le nombre de jours,
// pour présélectionner automatiquement la date de fin dès la date de début
// choisie (le jour de début reste, lui, validé par jours_disponibles/
// JourIndisponibleAlert comme pour toute activité). Les circuits ne sont
// volontairement pas couverts ici (plus complexes — plusieurs villes/étapes).
export function dureeJoursActivite(nom: string): number | null {
  const n = (nom || "").toLowerCase();
  const match = n.match(/(\d+)\s*jours?\b/);
  if (match && Number(match[1]) >= 2) return Number(match[1]);
  // Ex. "Louxor 1 jour visites & 1 jour Montgolfière" — 2 jours au total
  // sans que "2 jours" apparaisse littéralement dans le nom.
  if (n.includes("1 jour") && n.includes("montgolfi")) return 2;
  return null;
}

// Pour les récaps/rapports : certaines activités ressortent en plusieurs
// lignes distinctes alors que c'est la même prestation (transferts aéroport
// Hurghada dans les deux sens, city tour Hurghada matin/après-midi/sans
// créneau précisé...) — on les ramène ici à un seul nom canonique avant
// regroupement. Demande de Mélanie, 2026-10-28.
export function canonicalRecapActivityName(nom: string): string {
  const n = nom || "";
  // Transferts aéroport, quel que soit le sens — appliqué à toute ville
  // connue (demande de Mélanie, 2026-10-28, d'abord pour Hurghada puis
  // Louxor : même mécanisme pour toutes, pas la peine de redemander ville
  // par ville).
  for (const ville of VILLES_TRANSFERT_CONNUES) {
    const villeRe = ville.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (
      new RegExp(`^Transfert a[ée]roport\\s+${villeRe}\\s*-\\s*h[oô]tel\\b`, "i").test(n) ||
      new RegExp(`^Transfert h[oô]tel\\s+${villeRe}\\s*-\\s*a[ée]roport\\b`, "i").test(n) ||
      new RegExp(`^Transfert a[ée]roport\\s*-\\s*${villeRe}$`, "i").test(n)
    ) {
      return `Transfert aéroport ${ville}`;
    }
  }
  // Transfert Siwa bus station → aéroport du Caire : un transfert aéroport
  // Le Caire, juste avec un point de départ inhabituel (pas un hôtel).
  if (/^Transfert depuis la station Siwa bus station\b.*a[ée]roport du Caire/i.test(n)) {
    return "Transfert aéroport Le Caire";
  }
  // "City tour Hurghada", "City tour Hurghada — Matin", "... — Après-midi"
  // — mais pas "City Tour – El Gouna", une activité différente.
  if (/^City\s*tour\s+Hurghada(\s*[—-]\s*(Matin|Apr[eè]s-midi))?$/i.test(n)) {
    return "City tour Hurghada";
  }
  // "Louxor mini-bus" (saisie à la main, sans "en") et "Louxor en mini-bus"
  // (nom catalogue) désignent la même activité.
  if (/^Louxor\s+(en\s+)?mini-?bus$/i.test(n)) {
    return "Louxor en mini-bus";
  }
  // Transferts privatifs entre deux villes connues, dans les deux sens (même
  // principe que les transferts aéroport ci-dessus) — on ne fusionne que la
  // forme exacte "Transfert privatif VilleA - VilleB" (sans texte en plus
  // après la seconde ville), pour ne jamais mélanger une variante avec
  // arrêts/étapes supplémentaires (ex. "... avec arrêts Edfou et Kom Ombo")
  // qui est un circuit différent.
  const privatifMatch = /^Transfert privatif (.+?) - (.+)$/i.exec(n);
  if (privatifMatch) {
    const villeA = privatifMatch[1].trim();
    const villeB = privatifMatch[2].trim();
    if (VILLES_TRANSFERT_CONNUES.includes(villeA) && VILLES_TRANSFERT_CONNUES.includes(villeB)) {
      const [first, second] = [villeA, villeB].sort((a, b) => a.localeCompare(b, "fr"));
      return `Transfert privatif ${first} - ${second}`;
    }
  }
  // Balade à cheval "classique" (Matin/Après-midi) — distincte de la
  // variante "à la mer" juste en dessous.
  if (/^Balade à cheval(\s*[—-]\s*(Matin|Apr[eè]s-midi))?$/i.test(n)) {
    return "Balade à cheval";
  }
  if (/^Balade à cheval\s*-\s*mer(\s*—\s*(Matin|Apr[eè]s-midi|Coucher de soleil))?$/i.test(n)) {
    return "Balade à cheval - mer";
  }
  if (/^Balade à chameau(\s*[—-]\s*(Matin|Apr[eè]s-midi))?$/i.test(n)) {
    return "Balade à chameau";
  }
  if (/^City\s*Tour\s*[–-]?\s*El\s*Gouna(\s*—\s*(Matin|Apr[eè]s-midi))?$/i.test(n)) {
    return "City Tour – El Gouna";
  }
  if (/^Désert Blanc\s*\(?2 jours\s*(et|&)\s*1 nuit\)?$/i.test(n)) {
    return "Désert Blanc (2 jours et 1 nuit)";
  }
  if (/^Mini Egypt(\s*—\s*(Matin|Apr[eè]s-midi))?$/i.test(n)) {
    return "Mini Egypt";
  }
  if (/^Ozir[ée]a Island$/i.test(n)) {
    return "Oziréa Island";
  }
  if (/^Safari Buggy Famille(\s*—\s*(Matin|Apr[eè]s-midi|Coucher de soleil))?$/i.test(n)) {
    return "Safari Buggy Famille";
  }
  if (/^Safari Mix Quad\/Buggy(\s*—\s*(Matin|Apr[eè]s-midi))?$/i.test(n)) {
    return "Safari Mix Quad/Buggy";
  }
  if (/^Safari Quad Makadi(\s*—\s*Coucher de soleil)?$/i.test(n)) {
    return "Safari Quad Makadi";
  }
  if (/^Seascope(\s*—\s*(Matin|Apr[eè]s-midi))?$/i.test(n)) {
    return "Seascope";
  }
  if (/^Shooting photos (avec les dauphins \(en bassin\)|dauphins)$/i.test(n)) {
    return "Shooting photos avec les dauphins (en bassin)";
  }
  if (/^Speedboat priv[ée]\s*-\s*Maison des dauphins(\s*—\s*(Matin|Apr[eè]s-midi))?$/i.test(n)) {
    return "Speedboat privé - Maison des dauphins";
  }
  if (/^Speedboat semi-priv[ée]\s*(avec|-)\s*Maison des dauphins$/i.test(n)) {
    return "Speedboat semi-privé - Maison des dauphins";
  }
  if (/^Croisière (au fil du|sur le) Nil de Louxor vers Assouan \(5 jours\s*(et 4 nuits|\/4 nuits)\)$/i.test(n)) {
    return "Croisière au fil du Nil de Louxor vers Assouan (5 jours et 4 nuits)";
  }
  if (/^Yacht priv[ée]\s*[-(]\s*grand mod[èe]le\)?$/i.test(n)) {
    return "Yacht privé (grand modèle)";
  }
  // "Yatch" (faute de frappe, sans précision) — l'unique réservation
  // concernée compte 12 adultes, au-delà du maximum du petit modèle (10
  // personnes), donc forcément le grand modèle (2 à 15 personnes).
  if (/^Yatch$/i.test(n)) {
    return "Yacht privé (grand modèle)";
  }
  if (/^Plong[ée]e sous-marine$/i.test(n)) {
    return "Plongée sous-marine (initiation)";
  }
  // "City Tour" seul, sans précision de ville — rattaché à Hurghada.
  if (/^City\s*Tour$/i.test(n)) {
    return "City tour Hurghada";
  }
  if (/^Le Caire en avion(\s+avec\s+(Citadelle|GEM))?$/i.test(n)) {
    return "Le Caire en avion";
  }
  if (
    /^Le Caire 1 jour \(déjà sur place\)(\s+avec\s+GEM(\s*\(sans déjeuner\))?)?$/i.test(n) ||
    /^Cairo 1 day private$/i.test(n)
  ) {
    return "Le Caire 1 jour (déjà sur place)";
  }
  if (/^Le Caire 2 jours \(déjà sur place\)(\s+avec\s+GEM)?$/i.test(n)) {
    return "Le Caire 2 jours (déjà sur place)";
  }
  if (/^Le Caire en voiture priv[ée]e(,\s*avec\s+Saqqarah)?$/i.test(n)) {
    return "Le Caire en voiture privée";
  }
  // "Le Caire en mini-bus avec GEM" = la formule ViP avec musée, confirmé
  // par Mélanie — pas la même chose que "Le Caire en mini-bus" tout court
  // (sans musée), qui reste à part.
  if (/^Le Caire en mini-bus avec GEM$/i.test(n)) {
    return "Le Caire en mini-bus ViP (avec Grand Egyptian Museum)";
  }
  // Toutes les formules "demi-journée (4h)" en speedboat privé ensemble,
  // quelle que soit l'île (demande de Mélanie, 2026-10-28) — même principe
  // que la fusion "journée complète" juste en dessous.
  if (/^Speedboat priv[ée]\s.*(4h|demi-journ[ée]e)/i.test(n)) {
    return "Speedboat privé - demi-journée avec 1 île (4h)";
  }
  // Toutes les formules "journée complète" en speedboat privé ensemble,
  // quelle que soit l'île ou la combinaison d'îles (demande de Mélanie,
  // 2026-10-28) — mais pas le catamaran, un autre type de bateau.
  if (/^Speedboat priv[ée]\s.*journ[ée]e compl[èe]te/i.test(n)) {
    return "Speedboat privé - journée complète";
  }
  // Transfert privatif Caire ↔ Siwa, dans les deux sens — syntaxe "de X vers
  // Y" différente des autres transferts privatifs (d'où une règle à part,
  // Siwa n'étant pas dans VILLES_TRANSFERT_CONNUES).
  if (/^Transfert privatif (du Caire vers Siwa|de Siwa vers (Le )?Caire)$/i.test(n)) {
    return "Transfert privatif Caire - Siwa";
  }
  return n;
}

// Distingue le sens à partir du titre actuel — utilisé pour adapter le
// libellé du champ horaire ("arrivée" vs "départ") au bon moment du trajet.
export function senseTransfertAeroport(
  nomActiviteActuel: string
): "aeroport_hotel" | "hotel_aeroport" | null {
  if (/^Transfert aéroport .+? - hôtel\b/.test(nomActiviteActuel)) return "aeroport_hotel";
  if (/^Transfert hôtel .+? - aéroport\b/.test(nomActiviteActuel)) return "hotel_aeroport";
  return null;
}

// Les îles proposées pour les formules speedboat privé "journée complète"
// et "demi-journée" — le client doit en choisir une avant de continuer.
export const SPEEDBOAT_ILES = ["Orange Bay", "Paradise", "Hula Hula", "Magawish", "Oziréa"] as const;

export function isSpeedboat(nom: string) {
  return (nom || "").toLowerCase().includes("speedboat");
}

// Trajet fixe aller-retour Hurghada ↔ Le Caire, même jour — le billet_requis
// et les villes s'en déduisent automatiquement, plus besoin de case à cocher
// manuelle.
export function isLeCaireEnAvion(nom: string) {
  return (nom || "").trim().toLowerCase() === "le caire en avion";
}

// Acompte minimum exigé dès que le séjour inclut "Le Caire en avion" — le
// billet est acheté immédiatement et n'est pas remboursable (voir
// reglementAnnulation ci-dessus), donc l'agence a besoin d'un acompte qui
// couvre au moins ce risque avant de commander le billet. Règle validée
// avec Mélanie (2026-09), alignée sur le glossaire des activités (tarif
// "Bébé 0 à 1 an" à 60€, tout le reste — enfants 2-3 ans compris — au tarif
// plein) : 120€ par adulte, 120€ par enfant, 60€ pour un bébé de 0 à 1 an
// — calculé UNIQUEMENT à partir des compteurs numériques adultes/enfants/
// bebes du client, jamais depuis ages_enfants (texte libre saisi à la
// main, pas assez fiable pour un calcul d'argent).
export function acompteMinimumCaireEnAvion(client: Client): number {
  return (
    (Number(client.adultes) || 0) * 120 +
    (Number(client.enfants) || 0) * 120 +
    (Number(client.bebes) || 0) * 60
  );
}

// Le séjour a-t-il "Le Caire en avion" parmi ses activités actives (pas
// annulée) — sert à savoir si la règle d'acompte minimum ci-dessus
// s'applique encore, y compris si l'activité a été retirée après coup.
export function clientALeCaireEnAvion(reservations: Reservation[]): boolean {
  return reservationsActives(reservations).some((r) => isLeCaireEnAvion(r.nom_activite));
}

// Autres cas où l'agence achète elle-même un billet d'avion intérieur pour
// le client — l'activité générique "Billets d'avion" (vols achetés au cas
// par cas, hors trajet fixe du Caire) et tous les circuits multi-jours.
// Contrairement au Caire en avion, pas de trajet connu à l'avance : les
// villes restent à remplir à la main dans le tableau des billets d'avion.
export function needsBilletInterneGenerique(nom: string) {
  const n = (nom || "").trim().toLowerCase();
  return n === "billets d'avion" || n.includes("circuit");
}

// billet_requis est censé se mettre à true dès qu'une activité de ce type
// est créée (voir AddActivityWizard.tsx), mais chaque nouvel endroit qui
// crée/duplique/modifie une réservation (pack, import Notion, script DML,
// futur code jamais audité) est un nouvel endroit qui peut l'oublier — vécu
// deux fois sur "Le Caire en avion" (Manon DALLA COSTA, Sabrina ROCQ,
// 2026-09), sans jamais réussir à isoler un unique coupable. Plutôt que de
// compter sur CHAQUE point de création pour bien le renseigner, tout ce qui
// décide si une activité doit apparaître dans Suivis > Billets d'avion
// recalcule aussi directement depuis le nom — la colonne billet_requis en
// base reste utile (rattachement du fichier, étapes Hossam) mais n'est plus
// le SEUL chemin qui la rend visible.
export function billetRequisEffectif(r: { nom_activite: string; billet_requis: boolean }) {
  return r.billet_requis || isLeCaireEnAvion(r.nom_activite) || needsBilletInterneGenerique(r.nom_activite);
}

// Item catalogue générique dont le titre n'est pas fixe : au lieu du nom du
// catalogue, on demande à l'employé de le taper lui-même dès la sélection
// (ex. "Transfert marina aller / retour") — voir AddActivityWizard.tsx.
export function isTitreLibreActivity(nom: string) {
  return (nom || "").trim().toLowerCase() === "transfert aléatoire";
}

export type ReglementAnnulation = {
  remboursable: boolean;
  raison: string;
  prevenirHossam: boolean;
};

// Calcule si une activité annulée maintenant serait remboursable — jamais
// deviné depuis le nom de l'activité en texte libre (trop risqué sur une
// histoire d'argent), toujours à partir de billet_requis et de la règle
// d'annulation réglée une fois pour toutes sur l'activité du Catalogue.
// Règles validées avec Mélanie (2026-08) : billet d'avion et croisière/
// hôtel jamais remboursables sauf exception Hossam ; Siwa/Désert Blanc non
// remboursables sous 10 jours ; le reste (Hurghada) sous 24h, les
// excursions culturelles hors Hurghada sous 48h ; une annulation après la
// date de l'activité compte comme non-présentation, jamais remboursée.
export function reglementAnnulation(
  r: Reservation,
  catalogueItem: CatalogueItem | undefined,
  now: Date
): ReglementAnnulation {
  if (r.date_debut) {
    const heuresAvant = (Date.parse(r.date_debut + "T00:00:00") - now.getTime()) / 3600000;
    if (heuresAvant < 0) {
      return { remboursable: false, raison: "Non-présentation (date déjà passée)", prevenirHossam: false };
    }
    if (r.billet_requis) {
      return {
        remboursable: false,
        raison: "Billet d'avion requis — non remboursable sauf exception Hossam",
        prevenirHossam: true,
      };
    }
    const regle = catalogueItem?.regle_annulation || "hurghada_24h";
    if (regle === "non_remboursable") {
      return {
        remboursable: false,
        raison: "Activité non remboursable (croisière, hôtel...) sauf exception Hossam",
        prevenirHossam: true,
      };
    }
    if (regle === "siwa_desert_10j") {
      const joursAvant = heuresAvant / 24;
      return joursAvant >= 10
        ? { remboursable: true, raison: "Annulé à 10 jours ou plus — remboursable", prevenirHossam: false }
        : { remboursable: false, raison: "Annulé à moins de 10 jours — non remboursable", prevenirHossam: false };
    }
    const seuilHeures = regle === "culturelle_48h" ? 48 : 24;
    return heuresAvant >= seuilHeures
      ? { remboursable: true, raison: `Annulé à ${seuilHeures}h ou plus — remboursable`, prevenirHossam: false }
      : {
          remboursable: false,
          raison: `Annulé à moins de ${seuilHeures}h — non remboursable`,
          prevenirHossam: false,
        };
  }
  // Pas de date : on ne peut pas calculer de délai, on part du principe le
  // plus prudent pour l'agence.
  return { remboursable: false, raison: "Date d'activité inconnue", prevenirHossam: false };
}

// Le solde/acompte est unique par séjour (jamais par activité) — proposer un
// remboursement n'a de sens que si de l'argent a réellement été encaissé
// (acompte encaissé ou solde payé). Sans ça, "rembourser" rendrait de
// l'argent que l'agence n'a jamais reçu.
export function clientAPayeQuelqueChose(client: Client) {
  return !!((client.acompte_valide && client.acompte_paye) || client.solde_paye);
}

const BILLET_ETAPE_SHORT_LABELS: Record<string, string> = {
  attente_acompte: "Acompte en attente",
  a_envoyer_hossam: "À envoyer à Hossam",
  attente_hossam: "En attente du billet",
  a_envoyer_client: "Reçu — à envoyer au client",
  termine: "Envoyé au client",
};

export function billetEtapeShortLabel(etape: string) {
  return BILLET_ETAPE_SHORT_LABELS[etape] || etape;
}

// Les 3 étapes où Mélanie/Hossam doivent encore agir (par opposition à "reçu"
// ou "envoyé au client", qui n'appellent plus rien) — couleur rouge pour ce
// qui bloque côté billet lui-même, jaune pour ce qui bloque côté paiement.
export function billetAttenteBadge(etape: string): { label: string; className: string } | null {
  if (etape === "attente_acompte")
    return { label: "Acompte en attente", className: "bg-yellow-100 text-yellow-700" };
  if (etape === "a_envoyer_hossam")
    return { label: "À envoyer à Hossam", className: "bg-red-100 text-red-700" };
  if (etape === "attente_hossam")
    return { label: "En attente du billet", className: "bg-red-100 text-red-700" };
  return null;
}

// Patch à appliquer quand la photo/le fichier du billet est ajouté (ou
// retiré) à la réservation — factorisé pour que ReservationCard et la fiche
// détail de Suivis > Billets d'avion avancent l'étape et horodatent la
// réception exactement de la même façon (nécessaire pour que les rappels
// "pensez à l'envoyer au client" démarrent au bon moment, peu importe où le
// fichier a été déposé).
export function billetUploadPatch(r: Reservation, paths: string[]): Partial<Reservation> {
  const hadNone = (r.billet_liens || []).length === 0;
  const hasNow = paths.length > 0;
  const justAdded = hadNone && hasNow;
  const patch: Partial<Reservation> = {
    billet_liens: paths,
    billet_lien: paths[0] || "",
  };
  if (justAdded && (r.billet_etape === "attente_hossam" || r.billet_etape === "a_envoyer_hossam")) {
    patch.billet_etape = "a_envoyer_client";
    patch.billet_recu_le = new Date().toISOString();
  }
  // billet_requis reste parfois à false alors que le billet est bel et bien
  // déposé (ex. popup Hossam jamais déclenché à la création — vécu sur
  // Manon DALLA COSTA, invisible dans Suivis > Billets d'avion malgré "Le
  // Caire en avion" au programme) — un billet réellement joint suffit à
  // prouver qu'il était nécessaire, pas la peine d'attendre que quelqu'un
  // coche la case à part.
  if (justAdded && !r.billet_requis) {
    patch.billet_requis = true;
    if (isLeCaireEnAvion(r.nom_activite)) {
      patch.billet_ville_depart = patch.billet_ville_depart || r.billet_ville_depart || "Hurghada";
      patch.billet_ville_arrivee = patch.billet_ville_arrivee || r.billet_ville_arrivee || "Le Caire";
    }
    patch.billet_date = r.billet_date || r.date_debut;
  }
  return patch;
}

// Message prêt à coller dans le groupe WhatsApp "only flight ticket" avec
// Hossam — dateLabel est déjà formatée par l'appelant (chaque écran a sa
// propre fonction de format de date locale).
// Message prêt à coller tel quel dans le groupe WhatsApp "only flight
// ticket" avec Hossam — un nom par ligne (extraits des passeports dans
// billet_nom_complet, séparés par une virgule ou un retour à la ligne selon
// comment l'employée les a saisis), format jj/mm sans année.
export function hossamBilletMessage(r: Reservation, client: Client) {
  const dateLabel = r.billet_date
    ? (() => {
        const d = new Date(r.billet_date + "T00:00:00");
        return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
      })()
    : "?";
  const noms = (r.billet_nom_complet || "")
    .split(/[\n,]+/)
    .map((n) => n.trim())
    .filter(Boolean);
  const listeNoms = (noms.length > 0 ? noms : [client.nom || "Nom ?"]).map((n) => `- ${n}`).join("\n");
  return `Can you please book Cairo plane tickets for ${dateLabel} :\n${listeNoms}\nThey sent deposit ✅`;
}

// Balade à cheval / chameau — un enfant peut monter seul (son propre animal,
// tarif enfant plein) ou derrière un adulte (tarif accompagnateur) : la
// réponse se demande par enfant, avant l'étape des tarifs.
export function isChevalOuChameau(nom: string) {
  const n = (nom || "").toLowerCase();
  return n.includes("cheval") || n.includes("chameau");
}

// Le tarif adulte/enfant d'une balade à cheval/chameau est un tarif "par
// animal", pas "par personne" : un enfant seul sur son propre cheval/chameau
// paie plein tarif adulte, ce qui ne va pas de soi si le prix est juste
// affiché "Adulte X€" comme pour les autres activités.
export function chevalOuChameauMot(nom: string): "cheval" | "chameau" | "" {
  const n = (nom || "").toLowerCase();
  if (n.includes("chameau")) return "chameau";
  if (n.includes("cheval")) return "cheval";
  return "";
}

// Quad (Safari quad, Safari quad & dîner spectacle, au coucher du soleil…) —
// même logique que cheval/chameau : avec des enfants ou des ados, un quad
// par participant n'est pas automatique (ex. enfant en passager derrière un
// conducteur), donc on recommande d'écrire le texte affiché à la main.
export function isQuad(nom: string) {
  return (nom || "").toLowerCase().includes("quad");
}

// Montgolfière (Louxor) — interdite aux moins de 7 ans. Les 0-3 ans ne
// paient rien et ne montent pas ; les 4-7 ans ne montent pas non plus mais
// peuvent être du voyage (visites), au tarif "enfant 3 ans" du catalogue —
// champ réutilisé pour cette tranche d'âge précisément sur ces activités.
export function isMontgolfiereActivity(nom: string) {
  return (nom || "").toLowerCase().includes("montgolfi");
}

// Période haute saison récurrente chaque année (ex. croisières Nil : 20
// décembre au 7 janvier), définie en jour/mois "MM-DD" sur le catalogue —
// peut chevaucher le 31 décembre (ex. "12-20" à "01-07").
export function isDateInSaisonRange(
  dateStr: string | null,
  debutMMDD: string,
  finMMDD: string
): boolean {
  if (!dateStr || !debutMMDD || !finMMDD) return false;
  const md = dateStr.slice(5, 10);
  if (debutMMDD <= finMMDD) return md >= debutMMDD && md <= finMMDD;
  return md >= debutMMDD || md <= finMMDD;
}

// Tarif attendu pour une date donnée si l'activité a une haute saison
// configurée et que la date choisie tombe dedans — null sinon (pas de
// haute saison définie, ou date hors période).
export function hauteSaisonAttendu(
  dateStr: string | null,
  item: Pick<
    CatalogueItem,
    "haute_saison_debut" | "haute_saison_fin" | "haute_saison_pu_adulte" | "haute_saison_pu_enfant"
  >
): { pu_adulte: number; pu_enfant: number } | null {
  if (!isDateInSaisonRange(dateStr, item.haute_saison_debut, item.haute_saison_fin)) return null;
  return { pu_adulte: item.haute_saison_pu_adulte, pu_enfant: item.haute_saison_pu_enfant };
}

// Moment de la journée effectif d'une réservation, tous champs confondus —
// "creneau" (cheval/quad) et "moment" (speedboat…) désignent la même notion
// sous deux noms différents selon le type d'activité. "Journée" et "Plusieurs
// jours" ne sont pas un moment précis, donc ignorés pour la détection de
// chevauchement ci-dessous.
export function momentDeLaJournee(r: Reservation) {
  if (r.creneau) return r.creneau;
  if (r.moment && r.moment !== "Journée" && r.moment !== "Plusieurs jours") return r.moment;
  return "";
}

// Deux activités du même client à la même date et au même moment de la
// journée sont probablement une erreur de saisie (l'équipe ne peut pas être
// à deux endroits en même temps) — on renvoie la première réservation en
// conflit avec celle qui vient d'être modifiée, pour prévenir tout de suite.
export function findMomentConflict(
  reservations: Reservation[],
  reservationId: string
): Reservation | null {
  const current = reservations.find((r) => r.id === reservationId);
  if (!current || !current.date_debut) return null;
  const moment = momentDeLaJournee(current);
  if (!moment) return null;
  return (
    reservationsActives(reservations).find(
      (r) =>
        r.id !== reservationId &&
        r.date_debut === current.date_debut &&
        momentDeLaJournee(r).toLowerCase() === moment.toLowerCase()
    ) || null
  );
}

// Nombre d'animaux à réserver, affiché en anglais à côté du titre (équipe
// côté Égypte) avec une icône "important" — calculé à l'affichage plutôt
// que figé dans le titre au moment de la création, pour rester juste même
// si les participants sont modifiés ensuite depuis la fiche complète.
export function chevalChameauBadge(r: Reservation, client: Client) {
  if (!isChevalOuChameau(r.nom_activite)) return "";
  const { nbAd } = participantsFor(r, client);
  if (nbAd <= 0) return "";
  const estChameau = r.nom_activite.toLowerCase().includes("chameau");
  const animalLabel = estChameau ? `camel${nbAd > 1 ? "s" : ""}` : `horse${nbAd > 1 ? "s" : ""}`;
  return `❗ ${nbAd} ${animalLabel}`;
}

// "Safari Mix Quad/Buggy" : tarif au véhicule (25€/quad, 110€/buggy normal,
// 150€/buggy famille, sans limite de personnes par véhicule), demandé en
// "Forfait groupe" — voir AddActivityWizard.tsx.
export function isSafariMixQuadBuggy(nom: string) {
  return (nom || "").toLowerCase().includes("mix quad");
}

export const PRIX_QUAD_MIX = 25;
export const PRIX_BUGGY_NORMAL_MIX = 110;
export const PRIX_BUGGY_FAMILLE_MIX = 150;

export function prixSafariMixQuadBuggy(nbQuad: number, nbBuggyNormal: number, nbBuggyFamille: number) {
  return (
    (Number(nbQuad) || 0) * PRIX_QUAD_MIX +
    (Number(nbBuggyNormal) || 0) * PRIX_BUGGY_NORMAL_MIX +
    (Number(nbBuggyFamille) || 0) * PRIX_BUGGY_FAMILLE_MIX
  );
}

export function quadBuggyBadge(r: Reservation) {
  if (!isSafariMixQuadBuggy(r.nom_activite)) return "";
  const parts: string[] = [];
  if (r.nb_quad) parts.push(`${r.nb_quad} quad${r.nb_quad > 1 ? "s" : ""}`);
  if (r.nb_buggy_normal) parts.push(`${r.nb_buggy_normal} buggy${r.nb_buggy_normal > 1 ? "s" : ""}`);
  if (r.nb_buggy_famille) {
    parts.push(`${r.nb_buggy_famille} buggy${r.nb_buggy_famille > 1 ? "s" : ""} famille`);
  }
  return parts.join(" + ");
}

// D'anciennes activités ont pu se retrouver avec ce même texte figé "en
// dur" dans le titre (avant que ça devienne un badge calculé à part) — on
// le retire à l'affichage pour ne jamais le montrer en double.
export function cleanActivityTitle(nom: string) {
  return (nom || "").replace(/\s*—\s*❗\s*\d+\s*(horses?|camels?)\s*$/i, "");
}

export function isSpeedboatSunset(nom: string) {
  const n = (nom || "").toLowerCase();
  return isSpeedboat(n) && n.includes("sunset");
}

// 'complete' | 'demi' | null — les deux formules speedboat où le client doit
// choisir son île (catalogue : "... journée complète avec 1 île" / "...
// demi-journée avec 1 île").
export function speedboatIleType(nom: string): "complete" | "demi" | null {
  const n = (nom || "").toLowerCase();
  if (!isSpeedboat(n) || !n.includes("île")) return null;
  if (n.includes("journée complète")) return "complete";
  if (n.includes("demi-journée") || n.includes("demi journée")) return "demi";
  return null;
}

// Le titre affiché une fois l'île choisie — remplace le nom générique du
// catalogue ("... avec 1 île") par l'île réellement sélectionnée. L'option
// "2ème île" (voir OPTIONS_PRESETS) ajoute une seconde île au titre.
export function speedboatIleTitre(iType: "complete" | "demi", ile: string, ile2?: string) {
  const iles = ile2 ? `${ile} + ${ile2}` : ile;
  return iType === "demi" ? `Speedboat privé 4h avec ${iles}` : `Speedboat privé journée complète avec ${iles}`;
}

// "Journée" s'applique automatiquement, sans jamais le demander : le
// speedboat privé journée complète avec île, et les semi-privés Magawish et
// Oziréa n'ont qu'une seule formule horaire possible.
export function isSpeedboatFixedJournee(nom: string) {
  const n = (nom || "").toLowerCase();
  if (speedboatIleType(nom) === "complete") return true;
  return isSpeedboat(n) && n.includes("semi-privé") && (n.includes("magawish") || n.includes("oziréa"));
}

export function isSpeedboatPriveMaisonDauphins(nom: string) {
  const n = (nom || "").toLowerCase();
  return isSpeedboat(n) && n.includes("maison des dauphins") && !n.includes("semi");
}

export function isSpeedboatSemiPriveMaisonDauphins(nom: string) {
  const n = (nom || "").toLowerCase();
  return isSpeedboat(n) && n.includes("semi-privé") && n.includes("maison des dauphins");
}

export function isSeascope(nom: string) {
  return (nom || "").toLowerCase().includes("seascope");
}

export function isCityTour(nom: string) {
  return (nom || "").toLowerCase().includes("city tour");
}

// Un City tour (Hurghada, El Gouna) nécessite normalement 2 participants
// minimum ; réservé EXCEPTIONNELLEMENT pour une seule personne, elle paie
// le tarif de 2 personnes — jamais le tarif solo à 1 personne (demande de
// Mélanie, 2026-10-18). On ne touche jamais aux compteurs de participants
// réels (comme le supplément client seul déjà en place) : on ajoute le même
// tarif que celui de l'unique participant, compté une 2e fois, plutôt que
// de réécrire le calcul de base — reste cohérent même en mode "groupe" où
// cette règle ne s'applique simplement pas.
export function cityTourPlancherSupplement(
  r: Reservation,
  nbAd: number,
  nbEnf: number,
  nbBebe: number,
  nbAcc: number,
  nbEnf3: number
) {
  if (r.tarif_mode === "groupe" || !isCityTour(r.nom_activite)) return 0;
  const total = nbAd + nbEnf + nbBebe + nbAcc + nbEnf3;
  if (total !== 1) return 0;
  if (nbAd === 1) return Number(r.pu_adulte) || 0;
  if (nbEnf === 1) return Number(r.pu_enfant) || 0;
  if (nbBebe === 1) return Number(r.pu_bebe) || 0;
  if (nbAcc === 1) return Number(r.pu_accompagnateur) || 0;
  if (nbEnf3 === 1) return Number(r.pu_enfant_3ans) || 0;
  return 0;
}

// En dehors du sunset (horaire fixe), des formules "journée" fixes, et du
// semi-privé Maison des dauphins, tous les speedboat doivent préciser
// matin/après-midi — comme Seascope et les City Tour (Hurghada, El Gouna),
// qui utilisaient jusqu'ici une case à cocher générique "Matin / Après-midi"
// sans que le choix ne se retrouve nulle part (ni dans le titre, ni
// utilisable pour filtrer/trier).
export function needsMomentSpeedboat(nom: string) {
  if (isSeascope(nom)) return true;
  if (isCityTour(nom)) return true;
  if (!isSpeedboat(nom)) return false;
  if (isSpeedboatSunset(nom)) return false;
  if (isSpeedboatSemiPriveMaisonDauphins(nom)) return false;
  if (isSpeedboatFixedJournee(nom)) return false;
  return true;
}

// Activités où choisir "Coucher de soleil" comme créneau doit rebasculer
// sur une formule dédiée du catalogue (prix et détails propres), pas juste
// suffixer le titre — clé = nom exact de l'item catalogue "classique",
// valeur = nom exact de l'item catalogue "coucher de soleil" correspondant.
// Étendre cette table (plutôt que dupliquer la logique de switch) est le
// seul geste nécessaire pour ajouter un nouveau cas de ce genre.
export const CRENEAU_COUCHER_DE_SOLEIL_SWITCH: Record<string, string> = {
  "safari quad": "Safari quad au coucher du soleil",
  buggy: "Buggy Sunset",
};

// Nom de l'item catalogue "coucher de soleil" vers lequel basculer, ou null
// si cette activité n'a pas de formule dédiée pour ce créneau.
export function creneauCoucherDeSoleilCible(nom: string): string | null {
  return CRENEAU_COUCHER_DE_SOLEIL_SWITCH[(nom || "").toLowerCase().trim()] || null;
}

// Une activité de base qui a une formule "coucher de soleil" dédiée ne doit
// jamais recevoir de suffixe de titre générique sur son propre nom (matin/
// après-midi) — le switch gère le titre du créneau soleil couchant lui-même.
export function estBaseAvecFormuleCoucherDeSoleil(nom: string): boolean {
  return creneauCoucherDeSoleilCible(nom) !== null;
}

// Mini Egypt n'a pas de formule "coucher de soleil" (demande de Mélanie,
// 14/09) — les autres activités utilisant le créneau standard gardent les
// 3 choix.
export function creneauxDisponiblesPour(nom: string): readonly string[] {
  if ((nom || "").trim().toLowerCase() === "mini egypt") {
    return CRENEAUX_ACTIVITE.filter((c) => c !== "Coucher de soleil");
  }
  return CRENEAUX_ACTIVITE;
}

// Seuls items du catalogue dont le prix est légitimement variable au cas
// par cas (jamais un vrai "0€ oublié") — tapé à la main par l'employée à
// chaque utilisation, voir leur description dans le Catalogue. Toute autre
// activité validée à 0€ est une vraie donnée manquante à corriger.
// - "transfert aléatoire" : titre et prix retapés à chaque usage.
// - "yacht privé (petit modèle)" : glossaire officiel ("Sur demande") —
//   tarif au cas par cas selon dispo/nombre de personnes, à demander à
//   Hossam à chaque fois, jamais un montant fixe en catalogue.
// - "safari mix quad/buggy" : tarif au véhicule (25€/quad, 110€/buggy,
//   sans limite de personnes par véhicule), pas au forfait groupe — ce
//   modèle de prix "par véhicule" n'existe pas encore dans le schéma
//   catalogue actuel (tarif_mode ne connaît que "personne"/"groupe").
//   Restera à 0€ tant que ce mode de calcul n'est pas ajouté au produit.
const CATALOGUE_PRIX_VARIABLE_PAR_NOM = new Set([
  "transfert aléatoire",
  "yacht privé (petit modèle)",
  "safari mix quad/buggy",
]);

// Une activité catalogue "validée" (visible par l'équipe) dont le prix de
// base est resté à 0€ — vécu plusieurs fois (Buggy Sunset, Safari Buggy
// Famille...) : le Catalogue perd parfois un prix déjà saisi (voir la liste
// Direction "Catalogue : prix manquant"), sans que personne ne s'en
// aperçoive avant qu'un client soit facturé 0€. Respecte tarif_mode : un
// item "groupe" se juge sur prix_groupe_base, pas sur pu_adulte (toujours
// 0 dans ce mode).
export function catalogueItemPrixManquant(item: CatalogueItem): boolean {
  if (!item.valide) return false;
  if (CATALOGUE_PRIX_VARIABLE_PAR_NOM.has((item.nom || "").toLowerCase().trim())) return false;
  if (item.tarif_mode === "groupe") return !(Number(item.prix_groupe_base) > 0);
  return !(Number(item.pu_adulte) > 0);
}

// Pré-remplissage du forfait groupe : le forfait de base couvre déjà
// prix_groupe_base_pax personnes (des adultes en priorité) — seuls les
// adultes au-delà de ce nombre sont "en supplément". Les enfants ne sont
// jamais inclus dans le forfait de base, donc comptent tous en supplément.
export function groupeExtraCounts(nbAd: number, nbEnf: number, basePax: number, nbBebe: number = 0) {
  return {
    extra1: Math.max(0, nbAd - (Number(basePax) || 0)),
    extraEnfants: nbEnf,
    extraBebes: nbBebe,
  };
}

// Détecte l'intention "2ème île" sur le nom d'une option de manière souple
// (pas une égalité stricte avec le preset "2ème île") — certains catalogues
// ont déjà leur propre libellé pour cette option (ex. "Ajout d'une 2è île
// (=2 pax)"), créé avant l'ajout du preset ou reformulé à la main.
export function isDeuxiemeIleOption(nom: string) {
  const n = (nom || "").toLowerCase();
  return n.includes("île") && (n.includes("2") || n.includes("deux"));
}

// Affichage d'une option sur les cartes — les options vendues par
// participant (ex. Parachute, quantite > 1) doivent montrer le nombre
// dessus ("+5 participants Parachute"), les autres restent un simple nom.
export function formatOptionLabel(o: ReservationOption) {
  const quantite = Number(o.quantite) || 1;
  return quantite > 1 ? `+${quantite} participants ${o.nom}` : o.nom;
}

// Le champ ages_enfants/ages_bebes contient parfois juste des nombres
// ("4, 10", saisis via l'éditeur d'âges) et parfois déjà une phrase complète
// ("4 et 10 ans", copiée depuis Kommo) — sans ce garde-fou, l'affichage
// ajoutait systématiquement " ans" et doublait le mot pour le second cas.
// `unite` ne sert que pour les bébés (ages_bebes_unite peut valoir "mois") —
// enfants/ados restent toujours en années.
export function agesLabel(ages: string, unite: "ans" | "mois" = "ans") {
  const clean = (ages || "").trim();
  if (!clean) return "";
  return /\b(ans?|mois)\b/i.test(clean) ? ` (${clean})` : ` (${clean} ${unite})`;
}

// Un ado n'a pas de compteur dédié (pas de champ "nb_ados") — juste un
// booléen ados_presents + une liste d'âges texte (ages_ados) : ces
// voyageurs sont déjà inclus dans le nombre d'adultes (compté comme tel
// pour les tarifs), jamais un groupe à part. Affichés en annotation "(dont
// ...)" ACCOLÉE au nombre d'adultes plutôt qu'en item séparé — sinon "8
// adultes, ados (12 et 16 ans)" se lit à tort comme 8 adultes + des ados EN
// PLUS (vécu sur Lisa DIASPARRA, demande de Mélanie le 2026-09-17).
function adultesLabel(client: Client) {
  const nbAd = Number(client.adultes) || 0;
  let label = `${nbAd} adulte${nbAd > 1 ? "s" : ""}`;
  if (client.ados_presents) {
    const nbAdos = (client.ages_ados.match(/\d+/g) || []).length;
    const agesAdos = client.ages_ados.trim();
    label +=
      nbAdos > 0
        ? ` (dont ${nbAdos} ado${nbAdos > 1 ? "s" : ""}${agesAdos ? ` : ${agesAdos}` : ""})`
        : " (dont ados)";
  }
  return label;
}

// "2 adultes, 1 enfant (5 ans)" — résumé du nombre de participants d'un
// séjour, réutilisé partout où on affiche un client en un coup d'œil.
export function paxSummary(client: Client) {
  const parts: string[] = [adultesLabel(client)];
  if (client.enfants > 0) {
    parts.push(`${client.enfants} enfant${client.enfants > 1 ? "s" : ""}${agesLabel(client.ages_enfants)}`);
  }
  if (client.bebes > 0) {
    parts.push(
      `${client.bebes} bébé${client.bebes > 1 ? "s" : ""}${agesLabel(client.ages_bebes, client.ages_bebes_unite)}`
    );
  }
  return parts.join(", ");
}

export function participantsFor(r: Reservation, client: Client) {
  const nbAd =
    r.participants_mode === "tous" ? Number(client.adultes) || 0 : Number(r.participants_adultes) || 0;
  const nbEnf =
    r.participants_mode === "tous" ? Number(client.enfants) || 0 : Number(r.participants_enfants) || 0;
  // Le bébé se déduit du séjour du client comme adulte/enfant en mode
  // "tous" (c'est un vrai trait du séjour, pas propre à une activité).
  const nbBebe =
    r.participants_mode === "tous" ? Number(client.bebes) || 0 : Number(r.participants_bebes) || 0;
  // L'accompagnateur n'existe qu'au niveau d'une réservation précise (ex.
  // plongée) — pas de notion d'accompagnateur au niveau du séjour du
  // client, donc rien à récupérer en mode "tous".
  const nbAcc = r.participants_mode === "tous" ? 0 : Number(r.participants_accompagnateurs) || 0;
  // Même logique que l'accompagnateur : le tarif enfant 3 ans (ex. Le Caire
  // en avion) se saisit au cas par cas sur la réservation, jamais déduit du
  // total d'enfants du séjour.
  const nbEnf3 = r.participants_mode === "tous" ? 0 : Number(r.participants_enfants_3ans) || 0;
  return { nbAd, nbEnf, nbBebe, nbAcc, nbEnf3 };
}

// Résumé PAX partagé par la fiche client et la vue Réservations — l'ancienne
// version dupliquée dans chacune des deux vues avait fini par diverger (le
// bébé manquait dans l'une des deux), d'où ce point d'entrée unique.
export function paxLine(r: Reservation, client: Client) {
  if (r.pax_override) return r.pax_override;
  const { nbAd, nbEnf, nbBebe, nbAcc, nbEnf3 } = participantsFor(r, client);
  const showAges = r.participants_mode === "tous";
  const parts: string[] = [];
  // En mode "tous" nbAd === client.adultes — on réutilise directement
  // l'annotation "(dont N ados...)" de paxSummary plutôt que d'en garder
  // une variante à part qui pourrait diverger (voir adultesLabel).
  const adLabel = showAges ? adultesLabel(client) : `${nbAd} adulte${nbAd > 1 ? "s" : ""}`;
  parts.push(adLabel);
  if (nbEnf > 0) {
    let s = `${nbEnf} enfant${nbEnf > 1 ? "s" : ""}`;
    if (showAges) s += agesLabel(client.ages_enfants);
    parts.push(s);
  }
  // Tarif enfant 3 ans et accompagnateur ne se saisissent qu'au niveau
  // d'une réservation précise (jamais en mode "tous", voir
  // participantsFor) — sans cette ligne ils restaient invisibles partout
  // où paxLine est affiché (bons de confirmation, fiche client), alors
  // qu'ils comptent comme des participants à part entière sur l'activité.
  if (nbEnf3 > 0) {
    parts.push(`${nbEnf3} enfant${nbEnf3 > 1 ? "s" : ""} 3 ans`);
  }
  if (nbBebe > 0) {
    let s = `${nbBebe} bébé${nbBebe > 1 ? "s" : ""}`;
    if (showAges) s += agesLabel(client.ages_bebes, client.ages_bebes_unite);
    parts.push(s);
  }
  if (nbAcc > 0) {
    parts.push(`${nbAcc} accompagnateur${nbAcc > 1 ? "s" : ""}`);
  }
  return parts.join(", ");
}

// "encaissé le 31-08-2026 à 16h22" quand on a l'heure précise (rattachement
// automatique d'un paiement PayPal) — sinon juste la date (saisie manuelle,
// qui n'a pas d'heure fiable).
export function fmtEncaisseLe(dateEncaissement: string | null, encaisseTs: string | null) {
  if (!dateEncaissement) return "";
  const [y, m, d] = dateEncaissement.split("-");
  const dateLabel = `${d}-${m}-${y}`;
  if (!encaisseTs) return dateLabel;
  const dt = new Date(encaisseTs);
  const hh = String(dt.getHours()).padStart(2, "0");
  const mm = String(dt.getMinutes()).padStart(2, "0");
  return `${dateLabel} à ${hh}h${mm}`;
}

// Activités "partagées" (un même véhicule/bateau pour plusieurs clients) où
// on veut pousser les ventes pour remplir un groupe plutôt que d'en ouvrir
// un second à moitié vide. La capacité sert à calculer le reste (voir
// sharedActivityAlerts) — jamais à comparer le total brut au seuil, sinon
// un groupe qui dépasse la capacité (nouveau véhicule entamé) arrête d'être
// signalé alors qu'il a justement besoin d'être rempli à son tour.
export type SharedActivityInfo = { label: string; capacite: number };

export function sharedActivityCapacity(nom: string): SharedActivityInfo | null {
  const n = (nom || "").toLowerCase();
  if (n.includes("speedboat") && n.includes("semi") && n.includes("dauphins")) {
    return { label: "Speedboat semi-privé maison des dauphins", capacite: 6 };
  }
  if (n.includes("speedboat") && n.includes("semi") && n.includes("oziréa")) {
    return { label: "Speedboat semi-privé Oziréa", capacite: 6 };
  }
  if (n.includes("speedboat") && n.includes("semi") && n.includes("magawish")) {
    return { label: "Speedboat semi-privé Magawish", capacite: 6 };
  }
  if (n.includes("caire") && n.includes("mini-bus") && n.includes("vip")) {
    return { label: "Le Caire en mini-bus VIP", capacite: 8 };
  }
  if (n.includes("caire") && n.includes("mini-bus")) {
    return { label: "Le Caire en mini-bus", capacite: 8 };
  }
  if (n.includes("louxor") && n.includes("mini-bus")) {
    return { label: "Louxor en mini-bus", capacite: 8 };
  }
  return null;
}

export type SharedActivityAlert = {
  label: string;
  date: string;
  capacite: number;
  reste: number;
};

// Une alerte par (activité, date) dès qu'un groupe est entamé mais pas
// complet — le reste de la division par la capacité, pas le seuil brut :
// 2 pers. → reste 2 (à remplir) ; 6 pers. (bateau plein) → reste 0, silence ;
// 8 pers. → reste 2, un DEUXIÈME bateau vient de s'ouvrir avec 2 personnes,
// l'alerte revient donc automatiquement au lieu de rester éteinte.
export function sharedActivityAlerts(
  clients: Client[],
  reservations: Reservation[],
  todayStr: string,
  endStr: string
): SharedActivityAlert[] {
  const totals = new Map<string, number>();
  // reservationsActives() : sinon une place annulée restait comptée dans le
  // groupe (silence à tort sur un groupe en réalité entamé) et une
  // annulation pouvait aussi faire apparaître une fausse alerte "reste à
  // remplir" sur un groupe déjà complet côté actif.
  reservationsActives(reservations).forEach((r) => {
    if (!r.date_debut || r.date_debut < todayStr || r.date_debut > endStr) return;
    const info = sharedActivityCapacity(r.nom_activite);
    if (!info) return;
    const client = clients.find((c) => c.id === r.client_id);
    if (!client) return;
    const { nbAd, nbEnf } = participantsFor(r, client);
    const key = `${info.label}|${r.date_debut}|${info.capacite}`;
    totals.set(key, (totals.get(key) || 0) + nbAd + nbEnf);
  });
  const alerts: SharedActivityAlert[] = [];
  totals.forEach((total, key) => {
    const [label, date, capaciteStr] = key.split("|");
    const capacite = Number(capaciteStr);
    const reste = total % capacite;
    if (reste > 0) alerts.push({ label, date, capacite, reste });
  });
  return alerts.sort((a, b) => a.date.localeCompare(b.date));
}

// Le solde n'est jamais saisi à la main : c'est toujours le reste du
// séjour une fois l'acompte, les étapes de paiement libres et un éventuel
// avoir consommé déduits (même formule que PaiementsStep) — extrait ici
// pour être réutilisable ailleurs (ex. AnnulerActiviteModal) sans dupliquer
// le calcul avec un risque de désynchronisation.
export function soldeRestantSejour(
  client: Client,
  reservations: Reservation[],
  resaOptions: Record<string, ReservationOption[]>,
  resaTarifs: Record<string, ReservationTarif[]>,
  paiementsEtapes: PaiementEtape[]
) {
  const totalSejour = totalSejourMontant(client, reservations, resaOptions, resaTarifs);
  const acomptePaye = client.acompte_paye ? Number(client.acompte_montant) || 0 : 0;
  // reservationsActives(), pas reservations brut : sinon un avoir consommé
  // sur une activité ensuite annulée reste compté ici alors qu'elle ne
  // pèse plus dans totalSejour.
  const avoirUtilise = avoirUtiliseTotal(reservationsActives(reservations));
  const etapesSum = paiementsEtapes.reduce((s, e) => s + (Number(e.montant) || 0), 0);
  return Math.max(totalSejour - acomptePaye - etapesSum - avoirUtilise, 0);
}

// Le supplément Oziréa (repas sur l'île) ne s'applique que sur les formules
// "journée complète avec 1 île" (Speedboat/Catamaran) — la version "demi-
// journée (4h)" n'inclut pas de repas sur l'île, donc pas de supplément à
// appliquer même quand Oziréa est choisie comme île (demande de Mélanie,
// 2026-10-12 : le supplément se déclenchait à tort sur le 4h aussi).
export function ozireaRepasInclus(nomActivite: string) {
  // Attention : une fois l'île choisie, le titre affiché n'est plus le nom
  // catalogue brut ("... demi-journée avec 1 île (4h)") mais un titre
  // généré (voir speedboatIleTitre) qui remplace "1 île" par le nom de
  // l'île — "Speedboat privé 4h avec Oziréa" ne contient alors plus du tout
  // "demi-journée". Seul "journée complète" survit telle quelle dans les
  // deux formes (catalogue et titre généré), donc c'est ce qu'on teste
  // plutôt que l'absence de "demi-journée" (bug vécu le 2026-10-12 : le
  // supplément continuait de s'appliquer sur le 4h malgré le 1er correctif).
  return /journée complète/i.test(nomActivite || "");
}

// Total avant réduction/activité offerte — extrait de resaTotalMontant pour
// que reductionBadge (le petit badge affiché à côté du titre) puisse
// plafonner l'affichage de la réduction exactement comme le total facturé
// le fait déjà, sans dupliquer cette formule une troisième fois.
export function resaBrutMontant(
  r: Reservation,
  client: Client,
  options: ReservationOption[] = [],
  tarifs: ReservationTarif[] = []
) {
  const { nbAd, nbEnf, nbBebe, nbAcc, nbEnf3 } = participantsFor(r, client);
  // Forfait groupe (ex. speedboat, yacht) : le prix n'est pas par personne
  // mais un forfait de base pour un nombre de personnes inclus, plus un
  // tarif par personne supplémentaire et par enfant supplémentaire — ces
  // compteurs se saisissent au cas par cas, comme l'accompagnateur ou
  // l'enfant 3 ans, jamais déduits du séjour du client. pu_bebe est
  // réutilisé comme "PU bébé supp." en forfait groupe (comme le catalogue).
  const base =
    r.tarif_mode === "groupe"
      ? (Number(r.prix_groupe_base) || 0) +
        (Number(r.participants_extra1) || 0) * (Number(r.prix_groupe_extra1) || 0) +
        (Number(r.participants_extra_enfants) || 0) * (Number(r.prix_groupe_extra_enfant) || 0) +
        (Number(r.participants_extra_bebes) || 0) * (Number(r.pu_bebe) || 0)
      : nbAd * (Number(r.pu_adulte) || 0) +
        nbEnf * (Number(r.pu_enfant) || 0) +
        nbBebe * (Number(r.pu_bebe) || 0) +
        nbAcc * (Number(r.pu_accompagnateur) || 0) +
        nbEnf3 * (Number(r.pu_enfant_3ans) || 0);
  // Une option de croisière avec carte séparée (Montgolfière, Abu Simbel,
  // transfert) ne compte jamais ici — son prix est déjà sur sa propre carte.
  const optionsTotal = options.reduce(
    (s, o) => s + (o.prix_compte_ailleurs ? 0 : (Number(o.prix) || 0) * (Number(o.quantite) || 1)),
    0
  );
  const tarifsTotal = tarifs.reduce((s, t) => s + (Number(t.quantite) || 0) * (Number(t.pu) || 0), 0);
  const transfert = r.transfert_inclus ? 0 : Number(r.transfert_montant) || 0;
  // L'île Oziréa applique un supplément fixe par personne, quel que soit le
  // mode de tarification (forfait groupe pour ces speedboat) — appliqué
  // automatiquement dès que l'île est sélectionnée, jamais à saisir à la main.
  const supplementIle =
    r.ile_selectionnee === "Oziréa" && ozireaRepasInclus(r.nom_activite) ? nbAd * 30 + nbEnf * 15 : 0;
  const supplementGEM = isGrandEgyptianMuseum(r.site_caire) ? nbAd * 20 + nbEnf * 10 : 0;
  const cityTourPlancher = cityTourPlancherSupplement(r, nbAd, nbEnf, nbBebe, nbAcc, nbEnf3);
  return base + optionsTotal + tarifsTotal + transfert + supplementIle + supplementGEM + cityTourPlancher;
}

export function resaTotalMontant(
  r: Reservation,
  client: Client,
  options: ReservationOption[] = [],
  tarifs: ReservationTarif[] = []
) {
  const brut = resaBrutMontant(r, client, options, tarifs);
  // Activité offerte : le client ne paie rien, quel que soit le montant
  // enregistré (mis à jour pour suivre le total au moment où c'est décidé,
  // mais toujours plafonné au total réel pour ne jamais passer en négatif).
  const reduction = r.activite_offerte ? brut : Math.min(Math.max(Number(r.reduction_montant) || 0, 0), brut);
  return brut - reduction;
}

// Le Grand Egyptian Museum (nouveau musée) est en supplément par rapport aux
// autres sites du Caire — appliqué automatiquement dès qu'il est choisi comme
// site visité, jamais à saisir à la main. Gratuit pour les moins de 3 ans
// (déjà exclus de nbEnf, voir participantsFor).
export function isGrandEgyptianMuseum(siteCaire: string) {
  return siteCaire === "Grand Egyptian Museum (nouveau musée)";
}

// Libellé court en anglais du site du Caire choisi (pour l'équipe Égypte),
// affiché à côté du titre — les pyramides sont toujours visitées, seul le
// deuxième site varie selon le choix fait dans le pas-à-pas.
const SITE_CAIRE_EN: Record<string, string> = {
  "Musée du Caire (ancien musée)": "old museum",
  Saqqarah: "saqqarah",
  "Citadelle Mohamed Ali": "citadel",
  "Grand Egyptian Museum (nouveau musée)": "new museum",
  Souk: "souk",
};

export function siteCaireBadge(r: Reservation): string {
  if (!r.site_caire) return "";
  return `(pyramids + ${SITE_CAIRE_EN[r.site_caire] || r.site_caire})`;
}

// Même info que siteCaireBadge, mais au format attendu par le bloc équipe
// Égypte (Title Case, "New Museum GEM" plutôt que "new museum" pour éviter
// toute confusion avec l'ancien musée).
const SITE_CAIRE_EGYPT: Record<string, string> = {
  "Musée du Caire (ancien musée)": "Old Museum",
  Saqqarah: "Saqqarah",
  "Citadelle Mohamed Ali": "Citadel",
  "Grand Egyptian Museum (nouveau musée)": "New Museum GEM",
  Souk: "Souk",
};

export function siteCaireEgyptLine(r: Reservation): string {
  if (!r.site_caire) return "";
  return `(Pyramids + ${SITE_CAIRE_EGYPT[r.site_caire] || r.site_caire})`;
}

// Certaines activités du catalogue n'ont lieu que certains jours de la
// semaine (ex. Louxor en mini-bus : mardi/jeudi/dimanche seulement) — un
// jours_disponibles vide veut dire "tous les jours", jamais "aucun jour".
export function joursDisponiblesMismatch(dateStr: string | null, joursDisponibles: string[]) {
  if (!dateStr || !joursDisponibles || joursDisponibles.length === 0) return false;
  return !normalizeJoursDisponibles(joursDisponibles).includes(weekdayFr(dateStr));
}

// Certaines fiches catalogue ont accumulé le même jour en double casse
// ("lundi" et "Lundi") au fil des ressaisies — on ne veut jamais l'afficher
// deux fois ni comparer les jours en étant sensible à la casse.
export function normalizeJoursDisponibles(joursDisponibles: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  (joursDisponibles || []).forEach((j) => {
    const key = j.trim().toLowerCase();
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push(key.charAt(0).toUpperCase() + key.slice(1));
  });
  return out;
}

export function joursDisponiblesLabel(joursDisponibles: string[]) {
  return normalizeJoursDisponibles(joursDisponibles).join(", ");
}

function fmtEuros(n: number) {
  return (Number(n) || 0).toLocaleString("fr-FR");
}

function fmtDateFr(dateStr: string) {
  const d = new Date(dateStr + "T00:00:00");
  return d.toLocaleDateString("fr-FR", { day: "numeric", month: "long" });
}

export type ResaBreakdownLine = { label: string; amount: number };

// Détail du calcul du total d'une activité (ex. "25 € x 2 adultes = 50,00 €")
// — même composition que resaTotalMontant, ligne par ligne pour l'affichage.
export function resaBreakdown(
  r: Reservation,
  client: Client,
  options: ReservationOption[] = [],
  tarifs: ReservationTarif[] = [],
  allReservations: Reservation[] = [],
  hotelVille?: string
): ResaBreakdownLine[] {
  const { nbAd, nbEnf, nbBebe, nbAcc, nbEnf3 } = participantsFor(r, client);
  const lines: ResaBreakdownLine[] = [];

  if (r.tarif_mode === "groupe") {
    if (Number(r.prix_groupe_base) || 0) {
      lines.push({ label: "Forfait de base", amount: Number(r.prix_groupe_base) || 0 });
    }
    if (Number(r.participants_extra1) || 0) {
      lines.push({
        label: `${fmtEuros(r.prix_groupe_extra1)} € x ${r.participants_extra1} pers. supp.`,
        amount: (Number(r.participants_extra1) || 0) * (Number(r.prix_groupe_extra1) || 0),
      });
    }
    if (Number(r.participants_extra_enfants) || 0) {
      lines.push({
        label: `${fmtEuros(r.prix_groupe_extra_enfant)} € x ${r.participants_extra_enfants} enfant(s) supp.`,
        amount: (Number(r.participants_extra_enfants) || 0) * (Number(r.prix_groupe_extra_enfant) || 0),
      });
    }
    // pu_bebe est réutilisé comme "PU bébé supp." en forfait groupe (comme
    // le fait déjà le catalogue) — pas toujours 0€ (ex. Le Caire en avion).
    if (Number(r.participants_extra_bebes) || 0) {
      lines.push({
        label: `${fmtEuros(r.pu_bebe)} € x ${r.participants_extra_bebes} bébé(s) supp.`,
        amount: (Number(r.participants_extra_bebes) || 0) * (Number(r.pu_bebe) || 0),
      });
    }
  } else {
    if (nbAd > 0) {
      lines.push({
        label: `${fmtEuros(r.pu_adulte)} € x ${nbAd} adulte${nbAd > 1 ? "s" : ""}`,
        amount: nbAd * (Number(r.pu_adulte) || 0),
      });
    }
    if (nbEnf > 0) {
      lines.push({
        label: `${fmtEuros(r.pu_enfant)} € x ${nbEnf} enfant${nbEnf > 1 ? "s" : ""}`,
        amount: nbEnf * (Number(r.pu_enfant) || 0),
      });
    }
    if (nbBebe > 0) {
      lines.push({
        label: `${fmtEuros(r.pu_bebe)} € x ${nbBebe} bébé${nbBebe > 1 ? "s" : ""}`,
        amount: nbBebe * (Number(r.pu_bebe) || 0),
      });
    }
    if (nbAcc > 0) {
      lines.push({
        label: `${fmtEuros(r.pu_accompagnateur)} € x ${nbAcc} accompagnateur${nbAcc > 1 ? "s" : ""}`,
        amount: nbAcc * (Number(r.pu_accompagnateur) || 0),
      });
    }
    if (nbEnf3 > 0) {
      const trancheEnfant3 = r.pu_enfant_3ans_age || "3 ans";
      lines.push({
        label: `${fmtEuros(r.pu_enfant_3ans)} € x ${nbEnf3} enfant(s) ${trancheEnfant3}`,
        amount: nbEnf3 * (Number(r.pu_enfant_3ans) || 0),
      });
    }
  }

  options.forEach((o) => {
    const qty = Number(o.quantite) || 1;
    if (o.prix_compte_ailleurs) {
      const carte = allReservations.find(
        (rr) => rr.parent_reservation_id === r.id && rr.nom_activite === o.nom
      );
      lines.push({
        label: carte?.date_debut
          ? `Option ${o.nom} — prix compté sur sa carte du ${fmtDateFr(carte.date_debut)}`
          : `Option ${o.nom} — prix compté sur sa carte séparée`,
        amount: 0,
      });
      return;
    }
    lines.push({
      label: qty > 1 ? `Option ${o.nom} (${fmtEuros(o.prix)} € x ${qty})` : `Option ${o.nom}`,
      amount: (Number(o.prix) || 0) * qty,
    });
  });

  tarifs.forEach((t) => {
    if (!Number(t.quantite)) return;
    lines.push({
      label: `${t.label || "PU supplémentaire"} (${fmtEuros(t.pu)} € x ${t.quantite})`,
      amount: (Number(t.quantite) || 0) * (Number(t.pu) || 0),
    });
  });

  if (!r.transfert_inclus && Number(r.transfert_montant)) {
    lines.push({
      label: hotelVille ? `Taxe de transfert (${hotelVille})` : "Taxe de transfert",
      amount: Number(r.transfert_montant) || 0,
    });
  }

  const supplementIle =
    r.ile_selectionnee === "Oziréa" && ozireaRepasInclus(r.nom_activite) ? nbAd * 30 + nbEnf * 15 : 0;
  if (supplementIle) {
    lines.push({
      label: `Supplément Oziréa (30 € x ${nbAd} ad. + 15 € x ${nbEnf} enf.)`,
      amount: supplementIle,
    });
  }

  const supplementGEM = isGrandEgyptianMuseum(r.site_caire) ? nbAd * 20 + nbEnf * 10 : 0;
  if (supplementGEM) {
    lines.push({
      label: `Supplément Grand Egyptian Museum (20 € x ${nbAd} ad. + 10 € x ${nbEnf} enf.)`,
      amount: supplementGEM,
    });
  }

  const cityTourPlancher = cityTourPlancherSupplement(r, nbAd, nbEnf, nbBebe, nbAcc, nbEnf3);
  if (cityTourPlancher) {
    lines.push({
      label: "Minimum 2 participants (City tour)",
      amount: cityTourPlancher,
    });
  }

  const brut = lines.reduce((s, l) => s + l.amount, 0);
  const reduction = r.activite_offerte ? brut : Math.min(Math.max(Number(r.reduction_montant) || 0, 0), brut);
  if (reduction > 0) {
    const motif = r.reduction_motif ? ` (${r.reduction_motif})` : "";
    lines.push({
      label: `${r.activite_offerte ? "Activité offerte" : "Réduction"}${motif}`,
      amount: -reduction,
    });
  }

  return lines;
}
