import { normPhone, normText } from "./duplicates";
import { CONFIRME_AILLEURS, PROSPECT_STATUTS } from "./constants";

// Rapprochement prospect ↔ client confirmé.
//
// Le CRM crée une carte prospect dès le premier message Kommo (webhook
// Salesbot, /api/kommo/message) et un dossier confirmé quand une
// conseillère clique "+ Nouveau client". Quand ce dossier est créé sans
// relier le lead Kommo, les deux fiches cohabitent : la carte prospect
// reste comptée dans "Prospects à relancer", et chaque nouveau message
// la fait revivre. Ce module est la règle unique qui décide si deux
// fiches sont la même personne, et si on peut les fusionner sans
// demander — utilisé par le webhook, le tableau de bord, la recherche de
// doublons et le script de nettoyage, pour qu'ils ne divergent jamais.
//
// Constaté le 2026-12-26 sur les 12 cas donnés par Mélanie : les 12
// prospects portaient le lead Kommo, les 12 dossiers confirmés n'en
// portaient aucun, et le téléphone était identique des deux côtés.

export type FicheDoublon = {
  id: string;
  nom: string | null;
  statut: string;
  telephone: string | null;
  telephone_2: string | null;
  pseudo_contact: string | null;
  pseudo_contact_2: string | null;
  pseudo_contact_secondaire: string | null;
  kommo_lead_id: number | null;
  kommo_contact_id: number | null;
  date_debut: string | null;
  date_fin: string | null;
  kommo_sejour_debut_estime: string | null;
  kommo_sejour_fin_estime: string | null;
  created_at: string;
  doublon_traite: boolean | null;
};

/** Colonnes à sélectionner pour alimenter les fonctions de ce module. */
export const COLONNES_DOUBLON =
  "id, nom, statut, telephone, telephone_2, pseudo_contact, pseudo_contact_2, pseudo_contact_secondaire, kommo_lead_id, kommo_contact_id, date_debut, date_fin, kommo_sejour_debut_estime, kommo_sejour_fin_estime, created_at, doublon_traite";

// Une fiche "côté prospect" : les étapes du pipeline, plus
// CONFIRME_AILLEURS, qui n'appartient volontairement à aucune des deux
// listes de statuts (voir constants.ts) et reste donc invisible partout.
export function estCoteProspect(f: { statut: string }): boolean {
  return PROSPECT_STATUTS.includes(f.statut) || f.statut === CONFIRME_AILLEURS;
}

export function estConfirme(f: { statut: string }): boolean {
  return f.statut === "Client confirmé";
}

// Une fiche abandonnée en cours de route. Elle peut porter le même
// téléphone qu'un dossier confirmé : c'était la même personne, qui a
// fini par réserver ailleurs dans le CRM. Vécu avec Eljesa ZENUNI, dont
// la fiche "Client perdu" portait le lead Kommo pendant que le dossier
// confirmé, lui, n'en avait aucun. La fusion automatique ne les regarde
// que si l'appelant le demande explicitement (opts.inclurePerdus) —
// c'est une extension validée séparément par Mélanie, pas un
// élargissement silencieux de la règle.
export function estClientPerdu(f: { statut: string }): boolean {
  return f.statut === "Client perdu";
}

function telephones(f: FicheDoublon): string[] {
  return [f.telephone, f.telephone_2]
    .map((t) => normPhone(t))
    .filter((t) => t.length >= 6);
}

function pseudos(f: FicheDoublon): string[] {
  return [f.pseudo_contact, f.pseudo_contact_2, f.pseudo_contact_secondaire]
    .map((p) => normText(p))
    .filter(Boolean);
}

// Index des dossiers confirmés, construit UNE fois puis réutilisé.
//
// Sans lui, chaque fiche à classer comparait ses critères à ceux des 762
// dossiers confirmés, un par un : 1 643 × 762 ≈ 1,25 million de
// comparaisons, chacune avec des normalisations coûteuses (normalize NFD,
// regex). Mesuré le 2026-12-27 sur les vraies données : 1,1 s pour la
// tuile du tableau de bord et 1,9 s à chaque ouverture de fiche, sur un
// Mac — plusieurs secondes de page figée sur mobile, et le fil principal
// bloqué assez longtemps pour faire échouer le rafraîchissement du jeton
// Supabase entre onglets (déconnexions du 2026-12-27).
//
// Avec l'index, on ne regarde que les dossiers qui partagent réellement un
// identifiant : zéro ou un, presque toujours.
export type IndexConfirmes = {
  fiches: FicheDoublon[];
  rang: Map<string, number>;
  parLead: Map<number, FicheDoublon[]>;
  parContact: Map<number, FicheDoublon[]>;
  parTel: Map<string, FicheDoublon[]>;
  parPseudo: Map<string, FicheDoublon[]>;
};

function ajouter<K>(m: Map<K, FicheDoublon[]>, cle: K, f: FicheDoublon) {
  const liste = m.get(cle);
  if (liste) liste.push(f);
  else m.set(cle, [f]);
}

export function indexerConfirmes(confirmes: FicheDoublon[]): IndexConfirmes {
  const index: IndexConfirmes = {
    fiches: confirmes,
    rang: new Map(),
    parLead: new Map(),
    parContact: new Map(),
    parTel: new Map(),
    parPseudo: new Map(),
  };
  confirmes.forEach((f, i) => {
    index.rang.set(f.id, i);
    if (f.kommo_lead_id) ajouter(index.parLead, f.kommo_lead_id, f);
    if (f.kommo_contact_id) ajouter(index.parContact, f.kommo_contact_id, f);
    for (const t of telephones(f)) ajouter(index.parTel, t, f);
    for (const p of pseudos(f)) ajouter(index.parPseudo, p, f);
  });
  return index;
}

// Les seuls dossiers qui peuvent correspondre : ceux qui partagent au
// moins un identifiant. L'ordre reste celui de la liste d'origine, dont
// dépend le choix de la cible par défaut.
function candidatsPour(prospect: FicheDoublon, index: IndexConfirmes): FicheDoublon[] {
  const vus = new Map<string, FicheDoublon>();
  const prendre = (liste?: FicheDoublon[]) => {
    for (const f of liste ?? []) if (f.id !== prospect.id) vus.set(f.id, f);
  };
  if (prospect.kommo_lead_id) prendre(index.parLead.get(prospect.kommo_lead_id));
  if (prospect.kommo_contact_id) prendre(index.parContact.get(prospect.kommo_contact_id));
  for (const t of telephones(prospect)) prendre(index.parTel.get(t));
  for (const p of pseudos(prospect)) prendre(index.parPseudo.get(p));
  return [...vus.values()].sort(
    (a, b) => (index.rang.get(a.id) ?? 0) - (index.rang.get(b.id) ?? 0)
  );
}

/** Les critères de rapprochement partagés par les deux fiches. Vide = rien ne les relie. */
export function criteresCommuns(a: FicheDoublon, b: FicheDoublon): string[] {
  const raisons: string[] = [];
  if (a.kommo_lead_id && a.kommo_lead_id === b.kommo_lead_id) raisons.push("même lead Kommo");
  if (a.kommo_contact_id && a.kommo_contact_id === b.kommo_contact_id)
    raisons.push("même contact Kommo");
  const telsB = telephones(b);
  if (telephones(a).some((t) => telsB.includes(t))) raisons.push("même téléphone");
  const psB = pseudos(b);
  if (pseudos(a).some((p) => psB.includes(p))) raisons.push("même pseudo Instagram");
  return raisons;
}

// Dates du séjour : celles saisies à la main d'abord, l'estimation tirée
// de la conversation Kommo ensuite — un prospect n'a presque jamais de
// date_debut (champ rempli une fois le séjour confirmé), c'est
// précisément pour ça que la règle "le prospect n'a pas de dates" existe.
export function fenetreSejour(f: FicheDoublon): { debut: string; fin: string } | null {
  const debut = f.date_debut || f.kommo_sejour_debut_estime || "";
  if (!debut) return null;
  return { debut, fin: f.date_fin || f.kommo_sejour_fin_estime || debut };
}

// Une fenêtre déduite par l'IA de la conversation ("fin janvier", "début
// mai") n'est pas une date : elle tombe souvent à un ou deux jours du
// séjour réellement réservé. Sans tolérance, un prospect estimé au 1er
// mai et un séjour confirmé du 2 au 8 mai passaient pour deux voyages
// différents (vécu avec Lisa ASCENCIO).
const MARGE_ESTIMATION_JOURS = 7;

function estEstimation(f: FicheDoublon): boolean {
  return !f.date_debut;
}

function decaler(jour: string, jours: number): string {
  const d = new Date(`${jour}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + jours);
  return d.toISOString().slice(0, 10);
}

export function sejoursSeRecoupent(a: FicheDoublon, b: FicheDoublon): boolean {
  const fa = fenetreSejour(a);
  const fb = fenetreSejour(b);
  if (!fa || !fb) return false;
  const marge = (estEstimation(a) ? MARGE_ESTIMATION_JOURS : 0) + (estEstimation(b) ? MARGE_ESTIMATION_JOURS : 0);
  return decaler(fa.debut, -marge) <= fb.fin && fb.debut <= decaler(fa.fin, marge);
}

// Un nom de carte Kommo jamais renommé ("Lead #25248470", "Contact Kommo
// #123") ne dit rien de la personne : il ne peut ni confirmer ni
// infirmer qu'il s'agit du même client.
const NOM_PAR_DEFAUT_RE = /^(lead|contact)\s*(kommo)?\s*#\s*\d+$/i;

export function nomNonInformatif(nom: string | null): boolean {
  const n = (nom || "").trim();
  return !n || NOM_PAR_DEFAUT_RE.test(n);
}

// Même téléphone mais noms franchement différents (le mari et la femme,
// une amie qui réserve pour le groupe) : jamais de fusion automatique.
//
// Deux écritures du même nom restent compatibles : un prénom seul côté
// prospect ("Virginie" / "Virginie CATTIN"), un patronyme tronqué par
// l'équipe dans Kommo ("Camille COQ" / "Camille COQUEREL"), un accent en
// plus ou en moins. En revanche deux patronymes qui divergent vraiment
// ("Clémentine LEROUX" / "Clementine LEMATTRE") passent en vérification
// manuelle, même avec le même numéro : c'est exactement le cas que
// Mélanie a demandé de ne jamais fusionner tout seul.
function tokens(nom: string | null): string[] {
  return normText(nom)
    .split(" ")
    .filter((m) => m.length >= 3);
}

function tokenRetrouve(t: string, dans: string[]): boolean {
  return dans.some((u) => u === t || u.startsWith(t) || t.startsWith(u));
}

export function nomsIncompatibles(a: string | null, b: string | null): boolean {
  if (nomNonInformatif(a) || nomNonInformatif(b)) return false;
  const ta = tokens(a);
  const tb = tokens(b);
  if (ta.length === 0 || tb.length === 0) return false;
  // Le nom le plus court doit tenir entièrement dans le plus long.
  const [court, long] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  return !court.every((m) => tokenRetrouve(m, long));
}

export type ActionDoublon = "fusion_sure" | "a_verifier" | "ignorer";

export type VerdictDoublon = {
  action: ActionDoublon;
  /** Dossier confirmé à garder (fusion_sure) ou à signaler (a_verifier). */
  cible: FicheDoublon | null;
  /** Les autres dossiers confirmés qui correspondent aussi, s'il y en a. */
  autresCandidats: FicheDoublon[];
  raisons: string[];
  motif: string;
};

const IGNORER: VerdictDoublon = {
  action: "ignorer",
  cible: null,
  autresCandidats: [],
  raisons: [],
  motif: "",
};

/**
 * Décide quoi faire d'une carte prospect face aux dossiers confirmés.
 * Ne fusionne jamais de lui-même : il rend seulement un verdict.
 */
export function classerProspect(
  prospect: FicheDoublon,
  confirmes: FicheDoublon[] | IndexConfirmes,
  opts: { aDesReservations?: boolean; inclurePerdus?: boolean } = {}
): VerdictDoublon {
  const eligible =
    estCoteProspect(prospect) || (opts.inclurePerdus === true && estClientPerdu(prospect));
  if (!eligible) return IGNORER;
  // "Ce n'est pas un doublon" déjà répondu par une conseillère : on ne
  // repropose jamais le même rapprochement.
  if (prospect.doublon_traite) {
    return { ...IGNORER, motif: "déjà marqué « ce n'est pas un doublon »" };
  }

  // `confirmes` accepte la liste brute (appel isolé) ou l'index déjà
  // construit (traitement en masse) — voir indexerConfirmes.
  const index = Array.isArray(confirmes)
    ? indexerConfirmes(confirmes.filter(estConfirme))
    : confirmes;
  const candidats = candidatsPour(prospect, index)
    .map((c) => ({ c, raisons: criteresCommuns(prospect, c) }))
    .filter((x) => x.raisons.length > 0);
  if (candidats.length === 0) return IGNORER;

  const raisons = [...new Set(candidats.flatMap((x) => x.raisons))];
  const cibleParDefaut = candidats[0].c;
  const autres = candidats.slice(1).map((x) => x.c);
  const aVerifier = (motif: string, cible = cibleParDefaut): VerdictDoublon => ({
    action: "a_verifier",
    cible,
    autresCandidats: candidats.filter((x) => x.c.id !== cible.id).map((x) => x.c),
    raisons,
    motif,
  });

  // Ne devrait jamais arriver : une carte prospect ne porte ni activité ni
  // paiement. Si ça arrive quand même, on n'y touche surtout pas tout seul.
  if (opts.aDesReservations) {
    return aVerifier("le prospect porte déjà une réservation ou un paiement");
  }

  // Le prospect doit précéder le dossier confirmé. Sinon c'est sans doute
  // une ancienne cliente qui revient pour un nouveau voyage.
  const anterieurs = candidats.filter((x) => prospect.created_at < x.c.created_at);
  if (anterieurs.length === 0) {
    return aVerifier("le dossier confirmé existait avant la carte prospect");
  }

  // Plusieurs dossiers confirmés (quelqu'un qui revient chaque année) :
  // on ne tranche que si un seul recoupe les dates du prospect.
  let retenus = anterieurs;
  if (anterieurs.length > 1) {
    const recoupent = anterieurs.filter((x) => sejoursSeRecoupent(prospect, x.c));
    if (recoupent.length !== 1) {
      return aVerifier(
        `${anterieurs.length} dossiers confirmés correspondent, aucun ne recoupe seul les dates du prospect`
      );
    }
    retenus = recoupent;
  }

  const cible = retenus[0].c;
  // Le dossier confirmé porte déjà un AUTRE lead Kommo : une fiche ne
  // peut en porter qu'un (index unique, migration 0027), donc fusionner
  // ferait disparaître le lien du prospect sans le remplacer. C'est à
  // une conseillère de dire lequel des deux leads est le bon.
  if (prospect.kommo_lead_id && cible.kommo_lead_id && prospect.kommo_lead_id !== cible.kommo_lead_id) {
    return aVerifier(
      `le dossier confirmé est déjà relié à un autre lead Kommo (${cible.kommo_lead_id})`,
      cible
    );
  }
  if (nomsIncompatibles(prospect.nom, cible.nom)) {
    return aVerifier(`même contact mais noms différents (« ${prospect.nom} » / « ${cible.nom} »)`, cible);
  }

  // Dates : soit le prospect n'en a aucune (le cas courant), soit elles
  // doivent recouper celles du dossier confirmé.
  const prospectSansDates = fenetreSejour(prospect) === null;
  if (!prospectSansDates && !sejoursSeRecoupent(prospect, cible)) {
    return aVerifier("les dates du prospect ne recoupent pas celles du séjour confirmé", cible);
  }

  return {
    action: "fusion_sure",
    cible,
    autresCandidats: autres.filter((c) => c.id !== cible.id),
    raisons,
    motif: prospectSansDates
      ? "prospect antérieur, sans dates de séjour"
      : "prospect antérieur, dates du séjour concordantes",
  };
}

/**
 * Vrai si cette carte prospect correspond à un dossier confirmé — fusion
 * sûre ou simple doublon à vérifier. Sert à la sortir des relances et du
 * compteur du tableau de bord AVANT même la fusion.
 */
export function prospectDejaConfirme(
  prospect: FicheDoublon,
  confirmes: FicheDoublon[] | IndexConfirmes
): boolean {
  const v = classerProspect(prospect, confirmes);
  return v.action === "fusion_sure" || v.action === "a_verifier";
}

/**
 * Les cartes prospect qui correspondent à un dossier client confirmé —
 * fusion sûre ou doublon à vérifier. À exclure des relances et du
 * compteur du tableau de bord : la personne a déjà réservé, la relancer
 * est au mieux inutile, au pire gênant pour elle.
 *
 * Calculé en une passe sur toute la liste (O(prospects × confirmés) sur
 * des tableaux déjà en mémoire) plutôt qu'avec une requête par fiche.
 */
export function idsProspectsDoublons(fiches: FicheDoublon[]): Set<string> {
  const confirmes = fiches.filter(estConfirme);
  if (confirmes.length === 0) return new Set();
  const index = indexerConfirmes(confirmes);
  const ids = new Set<string>();
  for (const f of fiches) {
    if (!estCoteProspect(f)) continue;
    if (prospectDejaConfirme(f, index)) ids.add(f.id);
  }
  return ids;
}

/** Les fiches "Client perdu" qui correspondent à un dossier confirmé. */
export function classerPerdus(
  fiches: FicheDoublon[],
  avecReservations: Set<string> = new Set()
): { fiche: FicheDoublon; verdict: VerdictDoublon }[] {
  const index = indexerConfirmes(fiches.filter(estConfirme));
  const out: { fiche: FicheDoublon; verdict: VerdictDoublon }[] = [];
  for (const f of fiches) {
    if (!estClientPerdu(f)) continue;
    const verdict = classerProspect(f, index, {
      inclurePerdus: true,
      aDesReservations: avecReservations.has(f.id),
    });
    if (verdict.action !== "ignorer") out.push({ fiche: f, verdict });
  }
  return out;
}
