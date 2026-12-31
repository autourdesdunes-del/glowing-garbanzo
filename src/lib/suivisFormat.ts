import { CatalogueItem, Client, Reservation, ReservationOption } from "@/lib/types";
import { hideMoment, isMontgolfiereActivity, isSortieEnMer } from "@/lib/resa";
import { TRANSFERT_PHONE } from "@/lib/constants";

// Petits formateurs propres aux vues Suivis — extraits de SuivisView.tsx
// pour alléger ce fichier, sans changement de comportement.
export function euros(n: number) {
  return (Number(n) || 0).toLocaleString("fr-FR");
}
export function fmtDate(dateStr: string | null) {
  if (!dateStr) return "—";
  const d = new Date(dateStr + "T00:00:00");
  return d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
}
export function fmtDDMM(dateStr: string | null) {
  if (!dateStr) return "—";
  const d = new Date(dateStr + "T00:00:00");
  return d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" });
}
export function daysBetween(laterStr: string, earlierStr: string) {
  const a = new Date(laterStr + "T00:00:00");
  const b = new Date(earlierStr + "T00:00:00");
  return Math.round((a.getTime() - b.getTime()) / 86400000);
}
export function fmtDayColumn(dateStr: string) {
  const d = new Date(dateStr + "T00:00:00");
  return d.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" });
}
export function fmtMonthLabel(ym: string) {
  const d = new Date(ym + "-01T00:00:00");
  const label = d.toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
  return label.charAt(0).toUpperCase() + label.slice(1);
}
// timeZone explicite : sans lui, cette heure s'affichait selon le fuseau de
// l'appareil de qui regarde (ex. Mélanie en France voit une heure, Audray en
// Égypte en voit une autre pour le même horodatage) — toute l'équipe doit
// voir la même heure égyptienne, quel que soit l'endroit où elle se trouve
// (demande de Mélanie, 2026-12-15).
export function fmtDateTime(iso: string) {
  const d = new Date(iso);
  return d.toLocaleString("fr-FR", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Cairo",
  });
}
export function firstNameOf(nom: string) {
  return nom.trim().split(/\s+/)[0] || "";
}
export function auRevoirMessage(nom: string) {
  const prenom = firstNameOf(nom) || "—";
  return `Bonjour ${prenom} \n\nNous espérons que votre retour s'est bien passé.\n\nNous vous remercions d'avoir fait confiance à Autour des Dunes pour l'organisation de vos activités.\n\nCe sera avec grand plaisir que nous vous accueillerons à nouveau prochainement.\n\nL'équipe Autour des Dunes ☀️`;
}
export function avisMessage(nom: string) {
  const prenom = firstNameOf(nom) || "—";
  return `Bonjour ${prenom} \n\nJ'espère que vous allez bien ☺️\n\nJe me permets de vous envoyer un message pour savoir si vous seriez d'accord pour nous laisser un avis et partager avec nos voyageurs votre expérience à nos côtés \n\nCela prend quelques petites secondes mais cela nous aide beaucoup pour nous faire connaître comme nous sommes une jeune agence \n\nJe vous laisse le lien juste ici : \n\n➡️ Google : https://g.co/kgs/jUu71x\n\n➡️ Trip Advisor : https://www.tripadvisor.fr/Attraction_Review-g297549-d26856860-Reviews-Autour_des_Dunes-Hurghada_Red_Sea_and_Sinai.html\n\nEn vous remerciant par avance 🙏`;
}

export function horaireDetail(r: Reservation) {
  if (r.horaire_souhaite) return r.horaire_souhaite;
  if (r.moment && !hideMoment(r.nom_activite, r.horaire_souhaite)) return r.moment;
  return "";
}

export function pickupMissingTeamMessage(r: Reservation, client: Client) {
  const detail = horaireDetail(r);
  return `Missing pick-up — ${client.nom || "No name"} — ${r.nom_activite || "No activity name"}${
    detail ? ` (${detail})` : ""
  }`;
}

// Les activités "Transfert ville A - ville B" / "Transfert aéroport - ville"
// n'ont pas d'"activité" au sens propre : la phrase d'intro doit décrire le
// trajet ("de X vers Y") plutôt que citer le nom catalogue brut, et il n'y a
// rien à "prévoir" pour un simple trajet en voiture.
function transfertTrajet(nomActivite: string): string | null {
  const privatif = nomActivite.match(/^Transfert privatif (.+?) - (.+)$/i);
  if (privatif) return `de ${privatif[1]} vers ${privatif[2]}`;
  const aeroport = nomActivite.match(/^Transfert aéroport - (.+)$/i);
  if (aeroport) return `pour l'aéroport de ${aeroport[1]}`;
  return null;
}

// Parachute ascensionnel (activité dédiée, ex. "Parachute ascensionnel") ou
// speedboat avec l'option "Parachute" cochée — le nombre de participants
// n'est connu qu'une fois sur place, contrairement aux autres activités où
// l'horaire de pick-up suffit (demande de Mélanie, 2026-12-17).
export function isParachuteActivity(nom: string, options: ReservationOption[]) {
  if ((nom || "").toLowerCase().includes("parachute")) return true;
  return options.some((o) => o.nom === "Parachute");
}

export function pickupClientMessage(
  r: Reservation,
  client: Client,
  montantRestant: number,
  catalogue: CatalogueItem[],
  options: ReservationOption[] = []
) {
  const prenom = firstNameOf(client.nom) || "—";
  // Repli par nom exact quand la réservation n'est pas reliée au catalogue
  // (catalogue_item_id vide — activité saisie en texte libre plutôt que
  // choisie dans la liste) : sans ça, le message retombait sur "le
  // nécessaire pour l'activité" même quand la vraie liste existe bel et
  // bien côté catalogue, juste non reliée à cette réservation précise.
  const catalogueItem = r.catalogue_item_id
    ? catalogue.find((a) => a.id === r.catalogue_item_id)
    : catalogue.find((a) => a.nom === r.nom_activite) || null;
  const trajet = transfertTrajet(r.nom_activite || "");
  const introLigne = trajet
    ? `Le rendez-vous transfert ${trajet} est prévu demain à ${r.pickup_reel}, à l'extérieur, devant l'entrée de l'hôtel côté réception.`
    : `Le rendez-vous transfert pour votre activité ${r.nom_activite || "—"} est prévu demain à ${r.pickup_reel}, à l'extérieur, devant l'entrée de l'hôtel côté réception.`;
  // Ce qu'il faut prévoir vient du catalogue (liste structurée), pas du
  // champ libre de la réservation — c'est la vraie liste tenue à jour par
  // activité, alors que la copie sur la réservation peut être vide/périmée.
  const aPrevoirListe = catalogueItem?.a_prevoir_liste?.length
    ? catalogueItem.a_prevoir_liste.join(", ")
    : catalogueItem?.a_prevoir || r.a_prevoir || "le nécessaire pour l'activité";
  // Certaines activités (ex. Louxor : breakfast box, late dinner) ont besoin
  // d'un vrai paragraphe d'instructions à la place de "N'oubliez pas
  // d'emporter {liste}" — ce champ catalogue, quand rempli, remplace
  // entièrement cette ligne. Pour un simple trajet (transfert), il n'y a
  // rien à prévoir : on omet complètement cette section.
  const aPrevoirLigne = trajet
    ? ""
    : catalogueItem?.message_special
      ? catalogueItem.message_special
      : `N'oubliez pas d'emporter ${aPrevoirListe} 😊`;
  const soldeIci = client.solde_activite_id === r.id && !client.solde_paye;
  const paiementLigne = soldeIci
    ? `Comme convenu, vous pourrez régler le solde de ${euros(montantRestant)}€ en espèces en euros demain, auprès de notre représentant sur place.`
    : "";
  // La montgolfière (y compris Louxor 1 ou 2 jours avec montgolfière) exige
  // une pièce d'identité officielle pour l'embarquement — contrôle fait sur
  // place, un client sans CNI/passeport sur lui ne peut pas monter (demande
  // de Mélanie, 2026-10-18).
  const cniLigne = isMontgolfiereActivity(r.nom_activite || "")
    ? "🪪 Pensez à emporter avec vous votre carte d'identité ou votre passeport, obligatoire pour l'embarquement en montgolfière."
    : "";
  const parachuteLigne = isParachuteActivity(r.nom_activite || "", options)
    ? "Pour le parachute, prévoyez 30 min à 1 h d'attente sur place avant votre vol : le nombre de participants ne peut pas être connu à l'avance."
    : "";
  // Taxe gouvernementale d'accès aux réserves naturelles de la mer Rouge,
  // en vigueur depuis le 1er janvier 2027 — toutes les sorties en mer, en
  // espèces à bord (demande de Mélanie, 2026-12-31).
  const taxeMerLigne = isSortieEnMer(r.nom_activite || "")
    ? "Nouvelle taxe obligatoire du gouvernement égyptien depuis le 1er janvier 2027 : frais d'accès aux réserves naturelles de la mer Rouge, 5 $ par personne et par sortie (adultes et enfants), à régler directement à bord du bateau. Elle est imposée par l'État, pas par l'agence : le prix de votre activité ne change pas, prévoyez simplement cette somme en espèces."
    : "";
  // Point de RDV volontairement pas "devant la réception" tout court (trop
  // ambigu, lu comme "à l'intérieur") ni juste "à l'extérieur de l'hôtel"
  // (les clients s'arrêtaient alors à la barrière d'entrée du site, ~100m
  // avant le bâtiment) — "côté réception" les fait avancer jusqu'au
  // bâtiment tout en restant dehors (Mélanie, 2026-10-05).
  const transfertLigne = `⚠️ Pour toute demande au moment du transfert, merci de contacter uniquement ce numéro, qui gère directement votre transfert : ${TRANSFERT_PHONE}. Il est en contact direct avec votre chauffeur et pourra répondre à votre demande. Pour toutes vos autres questions, vous pouvez continuer à nous écrire ici.`;
  const corps = [
    introLigne,
    parachuteLigne,
    aPrevoirLigne,
    cniLigne,
    taxeMerLigne,
    paiementLigne,
    transfertLigne,
  ].filter(Boolean);
  return `Bonjour ${prenom},\n\n${corps.join("\n\n")}\nMerci ☀️`;
}
