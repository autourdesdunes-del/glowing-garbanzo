"use client";

import { useState } from "react";
import {
  Client,
  PaiementEtape,
  PaiementPrevu,
  Reservation,
  ReservationOption,
  ReservationTarif,
} from "@/lib/types";
import {
  avoirUtiliseTotal,
  MODE_TO_PAIEMENT_STATUT_KEY,
  reservationsActives,
  resaTotalMontant,
  soldeInclutAcompteImpaye,
} from "@/lib/resa";
import { todayStr } from "@/lib/dates";
import { useConfirm } from "@/components/ConfirmProvider";
import { MODES_PAIEMENT } from "@/lib/constants";
import SoldePayeConfirmModal from "@/components/SoldePayeConfirmModal";

function euros(n: number) {
  return (Number(n) || 0).toLocaleString("fr-FR");
}

// Prénom seul (premier mot du nom complet) — utilisé pour le message Bodé,
// qui doit rester court et direct.
function prenom(nomComplet: string) {
  return (nomComplet || "").trim().split(/\s+/)[0] || "Client";
}

// Raccourcis anglais donnés explicitement par Mélanie (2026-10-12) pour les
// activités dont le simple "premier mot" français (voir activiteMot
// ci-dessous) était soit incompréhensible pour Bodé (ex. "Le Caire en bus"
// → "Le"), soit resté en français alors que tout le message est en anglais
// (voir feedback_anglais_voulu_equipe_egypte). Vérifiés dans l'ordre : le
// premier qui matche gagne, donc les variantes les plus spécifiques (ex.
// "Le Caire en mini-bus ViP") doivent précéder les plus génériques (ex. "Le
// Caire en mini-bus").
const ACTIVITE_MOT_OVERRIDES: { match: (nom: string) => boolean; label: string }[] = [
  { match: (n) => n === "Le Caire 1 jour (déjà sur place)", label: "Cairo 1 day" },
  { match: (n) => n === "Le Caire 2 jours (déjà sur place)", label: "Cairo 2 days" },
  { match: (n) => n === "Le Caire en avion", label: "Cairo plane" },
  { match: (n) => n === "Le Caire en bus", label: "Cairo bus" },
  { match: (n) => n.startsWith("Le Caire en mini-bus ViP"), label: "Cairo van VIP" },
  { match: (n) => n === "Le Caire en mini-bus", label: "Cairo van" },
  { match: (n) => n === "Le Caire en voiture privée", label: "Cairo private" },
  { match: (n) => n.startsWith("Plongée"), label: "Diving" },
  { match: (n) => n === "RDV" || n === "RDV solde", label: "Payment meeting" },
  { match: (n) => n.startsWith("Balade à cheval"), label: "Horse" },
  { match: (n) => n.startsWith("Balade à chameau"), label: "Camel" },
  { match: (n) => n.startsWith("Abu Simbel"), label: "Abu simbel" },
  { match: (n) => n === "Louxor en bus", label: "Louxor bus" },
  { match: (n) => n === "Louxor en mini-bus", label: "Louxor van" },
  { match: (n) => n === "Louxor en voiture privée", label: "Louxor private" },
  { match: (n) => n.startsWith("Vol en Montgolfière"), label: "Balloon" },
  { match: (n) => n.includes("Louxor") && n.includes("Montgolfière"), label: "Louxor balloon" },
  { match: (n) => n.startsWith("Orange Bay"), label: "Orange bay" },
  { match: (n) => n.startsWith("Croisière"), label: "Nile Cruise" },
  { match: (n) => n.startsWith("Grand Safari Bédouin"), label: "Super safari" },
  { match: (n) => n.startsWith("City Tour – El Gouna") || n.startsWith("City tour El Gouna"), label: "City tour el gouna" },
  { match: (n) => n.startsWith("City tour Hurghada"), label: "City tour hurghada" },
  { match: (n) => n.startsWith("Maison des dauphins"), label: "Dolphin House" },
  { match: (n) => n.startsWith("L'Oasis de Siwa"), label: "Siwa" },
  { match: (n) => n.startsWith("Désert Blanc"), label: "White desert" },
  { match: (n) => n.startsWith("Nage avec les dauphins"), label: "Dolphin swim" },
  { match: (n) => n.startsWith("Spectacle dauphins"), label: "Dolphin show" },
  { match: (n) => n.startsWith("Shooting photos avec les dauphins"), label: "Dolphin photo" },
];

// Villes traduites pour "Transfert aéroport - X" -> "Airport transfer X" :
// seules Assouan et Le Caire ont un nom différent en anglais, Hurghada et
// Louxor restent identiques.
const VILLE_EN: Record<string, string> = {
  Assouan: "Aswan",
  "Le Caire": "Cairo",
};
function transfertAeroportLabel(nom: string): string | null {
  const m = nom.match(/^Transfert aéroport - (.+)$/);
  if (!m) return null;
  const ville = m[1].trim();
  return `Airport transfer ${VILLE_EN[ville] || ville}`;
}

// "Transfert privatif X - Y" (avec ou sans précision type "avec arrêts
// Edfou et Kom Ombo" à la suite) -> "Transfer X-Y", sans "private" (demande
// de Mélanie, 2026-10-12) — s'adapte à chaque paire de villes.
function transfertPrivatifLabel(nom: string): string | null {
  const m = nom.match(/^Transfert privatif ([^-]+) - ([^(]+?)(?:\s+avec .*)?$/);
  if (!m) return null;
  const depart = m[1].trim();
  const arrivee = m[2].trim();
  return `Transfer ${VILLE_EN[depart] || depart}-${VILLE_EN[arrivee] || arrivee}`;
}

// Premier mot du libellé d'activité (une fois le préfixe interne "Solde à
// l'activité — "/"Reprise à l'activité — " retiré) : le catalogue nomme la
// plupart des activités par leur mot-clé en premier ("Speedboat privé...",
// "Buggy Sunset", "Parachute ascensionnel"...), ce qui suffit à identifier
// l'activité dans un message Bodé sans le recopier en entier. Le message
// reste à copier/coller, donc ajustable à la main si ce raccourci tombe mal.
function activiteMot(libelle: string) {
  const nom = libelle
    .replace(/^Solde à l'activité — /, "")
    .replace(/^Reprise à l'activité — /, "");
  const aeroport = transfertAeroportLabel(nom);
  if (aeroport) return aeroport;
  const privatif = transfertPrivatifLabel(nom);
  if (privatif) return privatif;
  const override = ACTIVITE_MOT_OVERRIDES.find((o) => o.match(nom));
  if (override) return override.label;
  return nom.trim().split(/\s+/)[0] || "";
}

// Montant à afficher dans la devise réellement prévue pour l'encaissement —
// pas toujours des euros. Un solde réglé "à la première activité en EGP"
// (ou en mixte €+EGP) a son montant EGP déjà calculé au taux du jour dans
// egp_montant/solde_mixte_egp (voir PaiementResteFlow) : avant ce
// correctif, "Paiements du jour" affichait toujours l'équivalent en euros
// avec un "€" figé, ce qui ne dit rien du montant EGP réellement à
// récupérer sur place.
function montantAffiche(ligne: Ligne) {
  const c = ligne.client;
  if (c.solde_mode === "Espèces EGP" && c.egp_montant > 0) {
    return `${c.egp_montant.toLocaleString("fr-FR")} EGP`;
  }
  if (c.solde_mode === "Modes différents" && c.solde_mixte_egp > 0) {
    return `${euros(c.solde_mixte_eur)} € + ${c.solde_mixte_egp.toLocaleString("fr-FR")} EGP`;
  }
  return `${euros(ligne.montant)} €`;
}

// Message type envoyé à Bodé (équipe Égypte, en anglais — voir
// feedback_anglais_voulu_equipe_egypte) pour lui faire confirmer les
// paiements du jour un par un plutôt que de les lui décrire un par un à la
// main. Même format de montant que montantAffiche, condensé sans espace
// avant "€" (ex. "180€") et avec "egp" en minuscules (ex. "3600 egp"),
// repris tel quel de l'exemple donné par Mélanie le 13/09.
// Les lignes en retard (enRetard, voir computePaiementsDuJour) ne sont PAS
// redemandées à Bodé chaque jour : elles restent visibles dans "Paiements
// du jour" en priorité pour relancer l'équipe en interne, mais le message
// ne redemande une activité que le jour où elle est vraiment prévue — sinon
// Bodé recevrait indéfiniment la même question tant que personne n'a
// reprogrammé le règlement (demande de Mélanie, 2026-10-28).
export function bodePaiementsMessage(aPayer: Ligne[]) {
  const lignes = aPayer
    .filter((l) => !l.enRetard)
    .map((l) => {
      const montant = montantAffiche(l).replace(/ €$/, "€").replace(/ EGP$/, " egp").replace(" € + ", "€ + ");
      return `- ${prenom(l.client.nom)} ${activiteMot(l.libelle)} ${montant}`.trim();
    });
  return `Can you confirm payments of the day ?\n${lignes.join("\n")}`;
}

// Même calcul que soldeRestantFor (SuivisView) : total du séjour moins
// l'acompte déjà encaissé, les règlements intermédiaires et les avoirs
// consommés — c'est aussi le montant du solde une fois qu'il est marqué payé
// (rien dans ce calcul ne dépend de solde_paye), donc réutilisable pour
// l'afficher avant ET après.
function totalSejourDe(
  c: Client,
  reservations: Reservation[],
  resaOptions: Record<string, ReservationOption[]>,
  resaTarifs: Record<string, ReservationTarif[]>
) {
  return reservationsActives(reservations.filter((r) => r.client_id === c.id)).reduce(
    (sum, r) => sum + resaTotalMontant(r, c, resaOptions[r.id] || [], resaTarifs[r.id] || []),
    0
  );
}

function soldeDe(
  c: Client,
  reservations: Reservation[],
  resaOptions: Record<string, ReservationOption[]>,
  resaTarifs: Record<string, ReservationTarif[]>,
  paiementsEtapes: PaiementEtape[]
) {
  const acomptePaye = c.acompte_paye ? Number(c.acompte_montant) || 0 : 0;
  const totalSejour = totalSejourDe(c, reservations, resaOptions, resaTarifs);
  const avoirUtilise = avoirUtiliseTotal(
    reservationsActives(reservations.filter((r) => r.client_id === c.id))
  );
  const etapesSum = paiementsEtapes
    .filter((e) => e.client_id === c.id)
    .reduce((s, e) => s + (Number(e.montant) || 0), 0);
  return Math.max(totalSejour - acomptePaye - etapesSum - avoirUtilise, 0);
}

// Proposé quand la ligne est un solde rattaché à une activité précise
// (c.solde_activite_id) et qu'une prochaine activité existe pour y
// reporter le reste — permet de ne régler que l'activité du jour sans
// obliger à tout encaisser d'un coup.
type ReporterReste = {
  activiteId: string;
  activiteNom: string;
  montantDefaut: number;
  candidats: { id: string; nom: string; date: string }[];
};

type Ligne = {
  client: Client;
  libelle: string;
  montant: number;
  paye: boolean;
  // Marquer payé demande la date réelle du paiement (pas toujours
  // aujourd'hui — on rattrape parfois un règlement d'un jour précédent) ;
  // annuler n'a pas besoin de date. Le mode est optionnel : demandé
  // uniquement pour un solde (voir dateModal), ignoré par la reprise qui a
  // déjà le sien.
  onMarquerPaye: (date: string, mode?: string) => void;
  onAnnulerPaye: () => void;
  reporterReste?: ReporterReste | null;
  onReporterReste?: (p: { montant: number; montantEgp: number; mode: string; date: string; prochaineActiviteId: string }) => void;
  // Un règlement attendu un jour passé et toujours pas confirmé payé —
  // reste visible ici (priorité) tant que personne ne l'a traité, mais ne
  // doit PAS être redemandé à Bodé chaque jour via bodePaiementsMessage
  // (sinon la question repart indéfiniment sans qu'une nouvelle date ait
  // été reprogrammée) — demande de Mélanie, 2026-10-28, suite au règlement
  // de Clélia Malardenti resté sans suite du 16 au 25/10 faute de relance.
  enRetard?: boolean;
};

export function computePaiementsDuJour(
  clients: Client[],
  reservations: Reservation[],
  resaOptions: Record<string, ReservationOption[]>,
  resaTarifs: Record<string, ReservationTarif[]>,
  paiementsEtapes: PaiementEtape[],
  todayStr: string,
  onUpdateClient: (id: string, patch: Partial<Client>) => void,
  onMarquerRepriseReglee: (clientId: string, date: string) => void,
  onReporterReste: (
    clientId: string,
    p: { montant: number; montantEgp: number; mode: string; date: string; activiteId: string; activiteNom: string; prochaineActiviteId: string }
  ) => void,
  // Paiements prévus en nombre libre (voir migration 0155, PaiementPrevu) —
  // un montant noté à la main via "+ Ajouter un paiement à effectuer" dans
  // la fiche client (ex. Célia HARRARI, 80€ notés le jour même) n'apparaissait
  // JAMAIS ici : cette popup ne regardait que le solde et la reprise, jamais
  // la table paiements_prevus — un montant à récupérer pouvait donc rester
  // invisible du check du soir indéfiniment, demande de Mélanie, 2026-11-30.
  paiementsPrevus: PaiementPrevu[] = [],
  onMarquerPaiementPrevuRegle: (prevuId: string, date: string) => void = () => {}
) {
  const encaisses: Ligne[] = [];
  const aPayer: Ligne[] = [];

  for (const c of clients) {
    if (c.statut !== "Client confirmé") continue;

    // Solde
    const activiteLiee = c.solde_activite_id
      ? reservations.find((r) => r.id === c.solde_activite_id) || null
      : null;
    const soldeDateAttendue = c.solde_activite_id ? activiteLiee?.date_debut || null : c.solde_date;
    const soldeDateValide = c.solde_activite_id ? activiteLiee?.statut_resa !== "Annulée" && !!soldeDateAttendue : !!soldeDateAttendue;
    const soldeEstAujourdhui = soldeDateValide && soldeDateAttendue === todayStr;
    // Un solde pas encore marqué payé dont la date attendue est dépassée
    // reste affiché (priorité) au lieu de disparaître silencieusement —
    // demande de Mélanie, 2026-10-28 (voir enRetard sur le type Ligne).
    const soldeEnRetard = soldeDateValide && !c.solde_paye && (soldeDateAttendue as string) < todayStr;
    const soldeConcerneAujourdhui = soldeEstAujourdhui || soldeEnRetard;
    if (soldeConcerneAujourdhui && (c.solde_activite_id || c.solde_rdv_heure || c.solde_rdv_lieu)) {
      const montant = soldeDe(c, reservations, resaOptions, resaTarifs, paiementsEtapes);

      // Reporter le reste : seulement possible pour un solde rattaché à une
      // activité précise (pas un RDV), et seulement s'il existe une future
      // activité active à qui rattacher ce qui reste dû.
      let reporterReste: ReporterReste | null = null;
      if (activiteLiee) {
        const candidats = reservationsActives(reservations.filter((r) => r.client_id === c.id))
          .filter((r) => r.id !== activiteLiee.id && r.date_debut && r.date_debut > todayStr)
          .sort((a, b) => (a.date_debut || "").localeCompare(b.date_debut || ""));
        if (candidats.length > 0) {
          reporterReste = {
            activiteId: activiteLiee.id,
            activiteNom: activiteLiee.nom_activite || "activité",
            montantDefaut: resaTotalMontant(activiteLiee, c, resaOptions[activiteLiee.id] || [], resaTarifs[activiteLiee.id] || []),
            candidats: candidats.map((r) => ({ id: r.id, nom: r.nom_activite || "Activité sans nom", date: r.date_debut || "" })),
          };
        }
      }

      const ligne: Ligne = {
        client: c,
        libelle: c.solde_activite_id
          ? `Solde à l'activité — ${activiteLiee?.nom_activite || "activité"}`
          : "RDV solde",
        montant,
        paye: !!c.solde_paye,
        onMarquerPaye: (date, mode) =>
          onUpdateClient(c.id, {
            solde_paye: true,
            solde_date: date,
            ...(mode ? { solde_mode: mode } : null),
            // Figer le total séjour au moment du règlement — sinon une
            // activité ajoutée plus tard peut se retrouver absorbée en
            // silence dans un "Payé" qui ne l'a jamais couverte (voir
            // paiementProgress dans resa.ts).
            solde_montant: totalSejourDe(c, reservations, resaOptions, resaTarifs),
            // Fige aussi le montant réellement réglé ici (montant, déjà
            // affiché dans ce widget) — sans lui, une étape ajoutée plus
            // tard pour une tout autre activité se soustrayait du total
            // figé ci-dessus et faisait "disparaître" ce paiement déjà
            // encaissé (vécu : Elisa Simon, 46,22 € réglés au Safari quad
            // effacés par les 750 € de la plongée ajoutée après coup,
            // demande de Mélanie, 2026-10-28).
            solde_montant_recu: montant,
          }),
        onAnnulerPaye: () => onUpdateClient(c.id, { solde_paye: false, solde_date: null }),
        reporterReste,
        onReporterReste: reporterReste
          ? (p) => onReporterReste(c.id, { ...p, activiteId: reporterReste!.activiteId, activiteNom: reporterReste!.activiteNom })
          : undefined,
        enRetard: soldeEnRetard,
      };
      (c.solde_paye ? encaisses : aPayer).push(ligne);
    }

    // Reprise (nouvelle activité ajoutée après un solde déjà clôturé) —
    // même principe que la branche Solde ci-dessus, mais manquait
    // entièrement : une reprise à encaisser aujourd'hui même, à une
    // activité précise, était invisible ici (l'équipe pouvait simplement
    // oublier de la réclamer). Contrairement au solde, une reprise réglée
    // à distance (PayPal/Virement) n'a pas de date propre (pas de
    // "reprise_date") — seul le cas "réglée à une activité précise,
    // aujourd'hui" est détectable ici.
    //
    // Une reprise peut couvrir PLUSIEURS activités accumulées en même
    // temps (reprise_activite_ids, migration 0130) — avant ce correctif,
    // seule la première (reprise_activite_id, singulier) était vérifiée,
    // donc une 2ème activité ajoutée avec sa propre date (ex. Clélia
    // Malardenti : transfert du 17/10 réglé mais Caire 2 jours du 20/10
    // jamais vérifié) restait invisible ici dès que la 1ère activité de la
    // liste n'était plus "aujourd'hui" (demande de Mélanie, 2026-10-28).
    const activitesRepriseLiees = (
      Array.isArray(c.reprise_activite_ids) && c.reprise_activite_ids.length > 0
        ? c.reprise_activite_ids
        : c.reprise_activite_id
          ? [c.reprise_activite_id]
          : []
    )
      .map((id) => reservations.find((r) => r.id === id) || null)
      .filter((r): r is Reservation => !!r && r.statut_resa !== "Annulée" && !!r.date_debut);
    const activiteRepriseAujourdhui = activitesRepriseLiees.find((r) => r.date_debut === todayStr) || null;
    const activiteRepriseEnRetard =
      !activiteRepriseAujourdhui
        ? activitesRepriseLiees.find((r) => (r.date_debut as string) < todayStr) || null
        : null;
    const activiteRepriseLiee = activiteRepriseAujourdhui || activiteRepriseEnRetard;
    if (Number(c.reprise_montant) > 0 && activiteRepriseLiee) {
      aPayer.push({
        client: c,
        libelle: `Reprise à l'activité — ${activiteRepriseLiee.nom_activite || "activité"}`,
        montant: Number(c.reprise_montant) || 0,
        paye: false,
        onMarquerPaye: (date) => onMarquerRepriseReglee(c.id, date),
        // Pas de "marquer non payé" symétrique ici : contrairement au
        // solde (simple flag solde_paye), régler une reprise insère une
        // vraie étape de paiement — l'annuler doit passer par le bandeau
        // dédié de la fiche client (⚠️ En attente de règlement), qui sait
        // distinguer "jamais payé" de "payé puis annulé".
        onAnnulerPaye: () => {},
        enRetard: !activiteRepriseAujourdhui,
      });
    }
    // Une reprise réglée aujourd'hui (bouton "Marquer réglé") efface
    // reprise_montant à 0 une fois l'étape enregistrée (voir
    // marquerRepriseReglee/marquerRepriseRegleeGlobal) — sans ce bloc, la
    // ligne ci-dessus disparaissait purement et simplement au lieu de
    // basculer de "à payer" à "encaissé", donnant l'impression qu'un
    // paiement réellement reçu le jour même s'était volatilisé (vécu sur
    // Khaled TAZGHAT le 16/09). On la retrouve via la même étape de
    // paiement que celle insérée par ce bouton (note identique).
    const repriseRegleeAujourdhui = paiementsEtapes.find(
      (e) =>
        e.client_id === c.id &&
        e.date === todayStr &&
        e.note === "Activité réservée ultérieurement — nouveau règlement du solde"
    );
    if (repriseRegleeAujourdhui) {
      encaisses.push({
        client: c,
        libelle: `Reprise réglée — ${repriseRegleeAujourdhui.activite_nom || "activité"}`,
        montant: Number(repriseRegleeAujourdhui.montant) || 0,
        paye: true,
        onMarquerPaye: () => {},
        onAnnulerPaye: () => {},
      });
    }
    // Même logique que repriseRegleeAujourdhui ci-dessus, pour un paiement
    // prévu marqué réglé depuis cette même popup aujourd'hui — sans ça, la
    // ligne disparaissait simplement de "à payer" sans jamais apparaître
    // dans "Encaissés aujourd'hui", contrairement au solde et à la reprise.
    const prevuRegleAujourdhui = paiementsEtapes.find(
      (e) => e.client_id === c.id && e.date === todayStr && e.note === "Paiement prévu encaissé"
    );
    if (prevuRegleAujourdhui) {
      encaisses.push({
        client: c,
        libelle: prevuRegleAujourdhui.activite_nom
          ? `Paiement prévu réglé — ${prevuRegleAujourdhui.activite_nom}`
          : "Paiement prévu réglé",
        montant: Number(prevuRegleAujourdhui.montant) || 0,
        paye: true,
        onMarquerPaye: () => {},
        onAnnulerPaye: () => {},
      });
    }

    // Paiement prévu en nombre libre (ex. "80€ à payer" noté à la main dans
    // la fiche client, sans que ce soit un solde ni une reprise) — même
    // logique de priorité que le solde/la reprise ci-dessus : du jour même,
    // ou en retard et toujours pas réglé.
    for (const p of paiementsPrevus) {
      if (p.client_id !== c.id || p.statut !== "en_attente" || !p.date_prevue) continue;
      const prevuAujourdhui = p.date_prevue === todayStr;
      const prevuEnRetard = p.date_prevue < todayStr;
      if (!prevuAujourdhui && !prevuEnRetard) continue;
      aPayer.push({
        client: c,
        libelle: p.activite_nom ? `Paiement prévu — ${p.activite_nom}` : "Paiement prévu",
        montant: Number(p.montant) || 0,
        paye: false,
        onMarquerPaye: (date) => onMarquerPaiementPrevuRegle(p.id, date),
        // Pas de "marquer non payé" symétrique ici, comme pour la reprise —
        // annuler/supprimer un paiement prévu se fait depuis la fiche client.
        onAnnulerPaye: () => {},
        enRetard: prevuEnRetard,
      });
    }

    // Volontairement pas d'acompte ici (PayPal ou autre) — cette popup ne
    // couvre que le solde, la reprise et les paiements prévus réglés à une
    // activité précise ou une date donnée.
  }

  // Les retards remontent en premier — c'est la liste "priorité" demandée
  // par Mélanie, les nouveaux paiements du jour restant visibles juste
  // après plutôt que noyés au milieu.
  aPayer.sort((a, b) => Number(!!b.enRetard) - Number(!!a.enRetard));

  return { encaisses, aPayer };
}

export default function PaiementsDuJourModal({
  encaisses,
  aPayer,
  reservations,
  resaOptions,
  resaTarifs,
  paiementsEtapes,
  onOpenClient,
  onOpenClientForPaiements,
  onClose,
  onUpdateReservation,
}: {
  encaisses: Ligne[];
  aPayer: Ligne[];
  reservations: Reservation[];
  resaOptions: Record<string, ReservationOption[]>;
  resaTarifs: Record<string, ReservationTarif[]>;
  paiementsEtapes: PaiementEtape[];
  onOpenClient: (id: string) => void;
  onOpenClientForPaiements: (id: string) => void;
  onClose: () => void;
  // Badge de paiement indépendant par activité (voir resa.ts/paiementBadge)
  // — jamais déduit à nouveau de client.solde_*, donc à stamper à part.
  onUpdateReservation: (id: string, patch: Partial<Reservation>) => void;
}) {
  const [dateModal, setDateModal] = useState<{ ligne: Ligne; date: string; mode: string } | null>(null);
  // "Marquer payé" (ligne Solde) change le badge de TOUTES les activités du
  // client d'un coup — même règle que partout ailleurs (voir
  // SoldePayeConfirmModal) : on montre ce qui va changer avant d'appliquer.
  const [soldeConfirmPending, setSoldeConfirmPending] = useState<{ ligne: Ligne; date: string; mode: string } | null>(
    null
  );
  const [reporterModal, setReporterModal] = useState<{
    ligne: Ligne;
    montant: string;
    montantEgp: string;
    mode: string;
    date: string;
    prochaineActiviteId: string;
  } | null>(null);
  const [copiedBode, setCopiedBode] = useState(false);
  const confirm = useConfirm();

  const Row = ({ ligne }: { ligne: Ligne }) => (
    <div className="border-b border-neutral-100 py-2.5 last:border-0">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <button
            onClick={() => onOpenClient(ligne.client.id)}
            className="text-sm font-medium text-[#171717] hover:underline"
          >
            {ligne.client.nom || "Sans nom"}
          </button>
          {ligne.enRetard && (
            <span className="ml-2 rounded-full bg-red-100 px-1.5 py-0.5 text-[10px] font-medium text-red-700">
              En retard
            </span>
          )}
          <p className="text-xs text-neutral-500">{ligne.libelle}</p>
        </div>
        <span className="font-amounts flex-shrink-0 text-sm text-[#171717]">{montantAffiche(ligne)}</span>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center justify-end gap-1.5">
        <button
          onClick={() => onOpenClientForPaiements(ligne.client.id)}
          className="flex-shrink-0 rounded-md border border-neutral-200 px-2 py-1 text-xs font-medium text-neutral-600 hover:border-[#171717] hover:text-[#171717]"
        >
          Paiements
        </button>
        {!ligne.paye && ligne.reporterReste && (
          <button
            onClick={() =>
              setReporterModal({
                ligne,
                montant: String(ligne.reporterReste!.montantDefaut),
                montantEgp: "",
                mode: ligne.client.solde_mode || MODES_PAIEMENT[0],
                date: todayStr(),
                prochaineActiviteId: ligne.reporterReste!.candidats[0].id,
              })
            }
            className="flex-shrink-0 rounded-md border border-neutral-200 px-2 py-1 text-xs font-medium text-neutral-600 hover:border-[#171717] hover:text-[#171717]"
          >
            Cette activité seulement
          </button>
        )}
        <button
          onClick={async () => {
            if (ligne.paye) {
              ligne.onAnnulerPaye();
              return;
            }
            // Même garde-fou que partout ailleurs où on marque le solde payé
            // (ItineraryView, ActivityDetailModal, PaiementResteFlow) : un
            // acompte validé mais jamais réellement encaissé ne doit pas se
            // retrouver compté comme payé sans confirmation.
            if (soldeInclutAcompteImpaye(ligne.client)) {
              const ok = await confirm({
                title: "L'acompte n'a pas encore été marqué encaissé",
                message: `L'acompte de ${euros(ligne.client.acompte_montant)} € (${ligne.client.acompte_mode}) est toujours "en attente". En continuant, tout le séjour — acompte compris — sera considéré comme payé partout dans le dossier. Le montant collecté couvre-t-il bien aussi cet acompte ?`,
                confirmLabel: "Oui, l'acompte est inclus",
                cancelLabel: "Non, annuler",
              });
              if (!ok) return;
            }
            setDateModal({ ligne, date: todayStr(), mode: ligne.client.solde_mode || MODES_PAIEMENT[0] });
          }}
          className={`flex-shrink-0 rounded-md border px-2.5 py-1 text-xs font-medium ${
            ligne.paye
              ? "border-neutral-300 text-neutral-600 hover:border-red-400 hover:text-red-600"
              : "border-[#171717] bg-[#171717] text-white hover:opacity-90"
          }`}
        >
          {ligne.paye ? "Marquer non payé" : "Tout régler"}
        </button>
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={onClose}>
      <div
        className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-[6px] border border-[#eaeaea] bg-white p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h3 className="font-heading text-lg font-semibold text-[#171717]">Paiements du jour</h3>
          <button onClick={onClose} className="text-neutral-400 hover:text-neutral-600">
            ✕
          </button>
        </div>

        <div className="mb-2 flex items-center justify-between gap-2">
          <h4 className="text-sm font-semibold text-neutral-700">
            À payer aujourd&apos;hui {aPayer.length > 0 && `(${aPayer.length})`}
          </h4>
          {aPayer.length > 0 && (
            <button
              onClick={async () => {
                await navigator.clipboard.writeText(bodePaiementsMessage(aPayer));
                setCopiedBode(true);
                setTimeout(() => setCopiedBode(false), 2000);
              }}
              className="flex-shrink-0 rounded-md border border-[#171717]/20 px-2.5 py-1 text-xs font-medium text-[#171717] hover:bg-[#fafafa]"
            >
              {copiedBode ? "Copié ✓" : "Copier le message pour Bodé"}
            </button>
          )}
        </div>
        {aPayer.length === 0 ? (
          <p className="mb-4 text-sm text-neutral-400">Rien en attente.</p>
        ) : (
          <div className="mb-4">
            {aPayer.map((l, i) => (
              <Row key={`${l.client.id}-${l.libelle}-${i}`} ligne={l} />
            ))}
          </div>
        )}

        <h4 className="mb-2 text-sm font-semibold text-neutral-700">
          Encaissés aujourd&apos;hui {encaisses.length > 0 && `(${encaisses.length})`}
        </h4>
        {encaisses.length === 0 ? (
          <p className="text-sm text-neutral-400">Rien de nouveau.</p>
        ) : (
          <div>
            {encaisses.map((l, i) => (
              <Row key={`${l.client.id}-${l.libelle}-${i}`} ligne={l} />
            ))}
          </div>
        )}
      </div>

      {dateModal && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/30 p-4"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="w-full max-w-sm rounded-[6px] border border-[#eaeaea] bg-white p-6">
            <h3 className="font-heading mb-2 text-lg font-semibold text-[#171717]">
              Quand le client a-t-il payé ?
            </h3>
            <p className="mb-4 text-sm text-neutral-600">
              Renseigne la date et le mode réels du règlement — pas forcément
              aujourd&apos;hui ou le mode prévu si tu rattrapes un paiement déjà reçu autrement.
            </p>
            <label className="mb-1 block text-xs font-medium text-neutral-500">Date</label>
            <input
              type="date"
              value={dateModal.date}
              onChange={(e) => setDateModal({ ...dateModal, date: e.target.value })}
              className="mb-3 w-full rounded-md border border-neutral-300 px-3 py-2 text-sm"
            />
            <label className="mb-1 block text-xs font-medium text-neutral-500">Mode de règlement</label>
            <select
              value={dateModal.mode}
              onChange={(e) => setDateModal({ ...dateModal, mode: e.target.value })}
              className="mb-4 w-full rounded-md border border-neutral-300 px-3 py-2 text-sm"
            >
              {MODES_PAIEMENT.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
            <div className="flex flex-col gap-2">
              <button
                onClick={() => {
                  const d = dateModal.date || todayStr();
                  // Une ligne "Solde" affecte toutes les activités du
                  // client (un seul solde par client) — on passe par l'étape
                  // de confirmation. Une ligne "Reprise" ne touche, elle,
                  // que sa propre activité (onMarquerRepriseReglee), pas
                  // besoin de la même confirmation élargie.
                  if (dateModal.ligne.libelle.startsWith("Solde") || dateModal.ligne.libelle === "RDV solde") {
                    setSoldeConfirmPending({ ligne: dateModal.ligne, date: d, mode: dateModal.mode });
                    setDateModal(null);
                    return;
                  }
                  dateModal.ligne.onMarquerPaye(d, dateModal.mode);
                  setDateModal(null);
                }}
                className="rounded-md bg-[#171717] px-3 py-2 text-sm font-medium text-white hover:opacity-90"
              >
                Valider
              </button>
              <button
                onClick={() => setDateModal(null)}
                className="rounded-md border border-neutral-300 px-3 py-2 text-sm text-neutral-600 hover:bg-neutral-50"
              >
                Annuler
              </button>
            </div>
          </div>
        </div>
      )}

      {reporterModal && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/30 p-4"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="w-full max-w-sm rounded-[6px] border border-[#eaeaea] bg-white p-6">
            <h3 className="font-heading mb-2 text-lg font-semibold text-[#171717]">
              Régler seulement cette activité
            </h3>
            <p className="mb-4 text-sm text-neutral-600">
              Le reste du solde sera reporté à l&apos;activité choisie ci-dessous — il
              réapparaîtra ici ce jour-là.
            </p>
            <label className="mb-1 block text-xs font-medium text-neutral-500">Montant réglé aujourd&apos;hui (€)</label>
            <input
              type="number"
              min={0}
              value={reporterModal.montant}
              onChange={(e) => setReporterModal({ ...reporterModal, montant: e.target.value })}
              className="mb-3 w-full rounded-md border border-neutral-300 px-3 py-2 text-sm"
            />
            <label className="mb-1 block text-xs font-medium text-neutral-500">Mode de règlement</label>
            <select
              value={reporterModal.mode}
              onChange={(e) => setReporterModal({ ...reporterModal, mode: e.target.value })}
              className="mb-3 w-full rounded-md border border-neutral-300 px-3 py-2 text-sm"
            >
              {MODES_PAIEMENT.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
            {reporterModal.mode === "Espèces EGP" && (
              <>
                <label className="mb-1 block text-xs font-medium text-neutral-500">Montant remis en EGP</label>
                <input
                  type="number"
                  min={0}
                  value={reporterModal.montantEgp}
                  onChange={(e) => setReporterModal({ ...reporterModal, montantEgp: e.target.value })}
                  className="mb-3 w-full rounded-md border border-neutral-300 px-3 py-2 text-sm"
                />
              </>
            )}
            <label className="mb-1 block text-xs font-medium text-neutral-500">Date du règlement</label>
            <input
              type="date"
              value={reporterModal.date}
              onChange={(e) => setReporterModal({ ...reporterModal, date: e.target.value })}
              className="mb-3 w-full rounded-md border border-neutral-300 px-3 py-2 text-sm"
            />
            <label className="mb-1 block text-xs font-medium text-neutral-500">
              Reporter le reste à cette activité
            </label>
            <select
              value={reporterModal.prochaineActiviteId}
              onChange={(e) => setReporterModal({ ...reporterModal, prochaineActiviteId: e.target.value })}
              className="mb-4 w-full rounded-md border border-neutral-300 px-3 py-2 text-sm"
            >
              {reporterModal.ligne.reporterReste?.candidats.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.nom} — {r.date}
                </option>
              ))}
            </select>
            <div className="flex flex-col gap-2">
              <button
                onClick={() => {
                  reporterModal.ligne.onReporterReste?.({
                    montant: Number(reporterModal.montant) || 0,
                    montantEgp: Number(reporterModal.montantEgp) || 0,
                    mode: reporterModal.mode,
                    date: reporterModal.date || todayStr(),
                    prochaineActiviteId: reporterModal.prochaineActiviteId,
                  });
                  setReporterModal(null);
                }}
                className="rounded-md bg-[#171717] px-3 py-2 text-sm font-medium text-white hover:opacity-90"
              >
                Valider
              </button>
              <button
                onClick={() => setReporterModal(null)}
                className="rounded-md border border-neutral-300 px-3 py-2 text-sm text-neutral-600 hover:bg-neutral-50"
              >
                Annuler
              </button>
            </div>
          </div>
        </div>
      )}
      {soldeConfirmPending && (
        <SoldePayeConfirmModal
          client={soldeConfirmPending.ligne.client}
          reservations={reservations.filter((r) => r.client_id === soldeConfirmPending.ligne.client.id)}
          resaOptions={resaOptions}
          resaTarifs={resaTarifs}
          paiementsEtapes={paiementsEtapes.filter((e) => e.client_id === soldeConfirmPending.ligne.client.id)}
          newLabel={`Payé - ${soldeConfirmPending.mode}`}
          onCancel={() => setSoldeConfirmPending(null)}
          onConfirm={(activiteIds) => {
            soldeConfirmPending.ligne.onMarquerPaye(soldeConfirmPending.date, soldeConfirmPending.mode);
            const key = MODE_TO_PAIEMENT_STATUT_KEY[soldeConfirmPending.mode] || "paye_eur";
            activiteIds.forEach((id) => onUpdateReservation(id, { paiement_statut: key }));
            setSoldeConfirmPending(null);
          }}
        />
      )}
    </div>
  );
}
