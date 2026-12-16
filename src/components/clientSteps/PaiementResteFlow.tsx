"use client";

import { useState } from "react";
import {
  Client,
  ClientHotel,
  PaiementEtape,
  Reservation,
  ReservationOption,
  ReservationTarif,
} from "@/lib/types";
import { hotelDuRdv } from "@/lib/hotelHelp";
import { ASSIGNE_A_OPTIONS } from "@/lib/constants";
import { todayStr } from "@/lib/dates";
import { getEurToEgpRate } from "@/lib/exchangeRate";
import {
  fmtEncaisseLe,
  MODE_TO_PAIEMENT_STATUT_KEY,
  soldeInclutAcompteImpaye,
  StatutPaiementKey,
} from "@/lib/resa";
import { euros, fmtDateDMY } from "@/lib/contactStepFormat";
import {
  RDV_MODES,
  RDV_MODE_LABELS,
  BADGE_TERMINAL_CB,
  estPaiementCb,
  fraisCb,
  libelleModeRdv,
  montantAEncaisser,
} from "@/lib/paiementRdv";
import { Field } from "@/components/Field";
import MontantEgpField from "@/components/MontantEgpField";
import { useConfirm } from "@/components/ConfirmProvider";
import { useToast } from "@/components/ToastProvider";
import SoldePayeConfirmModal from "@/components/SoldePayeConfirmModal";

// Bouton "Marquer encaissé" / "Encaissé ✅" réutilisé partout où un montant
// attend d'être pointé comme réglé (solde RDV, solde à l'activité...).
export function EncaisseButton({
  paye,
  onMarquer,
  onAnnuler,
  marquerLabel = "Marquer encaissé",
  onDifferent,
  differentLabel = "Réglé autrement",
  onMontantDifferent,
  montantDifferentLabel = "Montant du règlement différent ?",
}: {
  paye: boolean;
  onMarquer: () => void;
  onAnnuler: () => void;
  marquerLabel?: string;
  onDifferent?: () => void;
  differentLabel?: string;
  // Distinct de onDifferent (qui change de MODE de paiement) : ici le mode
  // reste le même, seul le montant réellement reçu diffère de celui prévu
  // (ex. frais PayPal déduits) — sans cette 3e option, rien ne permettait
  // de le signaler pour le solde, contrairement à l'acompte qui l'a déjà.
  // Utilisée aussi une fois payé (voir ci-dessous) pour CORRIGER le montant
  // après coup, sans avoir à décocher "Encaissé" puis tout refaire.
  onMontantDifferent?: () => void;
  montantDifferentLabel?: string;
}) {
  if (paye) {
    return (
      <div className="flex flex-col items-end gap-1">
        <button
          onClick={onAnnuler}
          className="whitespace-nowrap rounded-md bg-green-600 px-3 py-1.5 text-xs font-medium text-white hover:opacity-90"
        >
          Encaissé ✅
        </button>
        {onMontantDifferent && (
          // Corriger après coup (ex. le client a finalement payé moins que
          // prévu ce jour-là) sans devoir d'abord annuler "Encaissé" puis
          // tout refaire — vécu sur Séverine SORANZO le 2026-09-14 : 650€
          // réellement reçus au lieu des 700€ attendus, découvert après
          // avoir déjà marqué le paiement encaissé.
          <button
            onClick={onMontantDifferent}
            className="whitespace-nowrap text-[10px] font-medium text-neutral-500 underline hover:text-neutral-700"
          >
            Modifier le montant
          </button>
        )}
      </div>
    );
  }
  return (
    <div className="flex flex-col items-end gap-1">
      <span className="text-[10px] font-semibold text-yellow-700">En attente</span>
      <button
        onClick={onMarquer}
        className="whitespace-nowrap rounded-md bg-[#171717] px-3 py-1.5 text-xs font-medium text-white hover:opacity-90"
      >
        {marquerLabel}
      </button>
      {onDifferent && (
        <button
          onClick={onDifferent}
          className="whitespace-nowrap text-[10px] font-medium text-neutral-500 underline hover:text-neutral-700"
        >
          {differentLabel}
        </button>
      )}
      {onMontantDifferent && (
        <button
          onClick={onMontantDifferent}
          className="whitespace-nowrap text-[10px] font-medium text-neutral-500 underline hover:text-neutral-700"
        >
          {montantDifferentLabel}
        </button>
      )}
    </div>
  );
}

// Écart entre ce qui était attendu au solde (avant ajustement de l'acompte)
// et ce qui l'est réellement — affiché à l'identique quel que soit le mode
// choisi pour le solde (RDV, virement/paypal/CB, activité), pour que ça
// fonctionne pour chaque client, pas seulement "paiement à l'activité".
function EcartAcompteLine({
  reel,
  prevu,
  entreProchesOublie,
  // "acompte" par défaut (usage historique) — mais ce même composant sert
  // aussi à afficher l'écart sur le SOLDE (solde_montant_recu), qui disait
  // à tort "montant de l'acompte ajusté" même quand c'est le solde qui a
  // été réglé pour un montant différent.
  contexte = "acompte",
}: {
  reel: number;
  prevu: number;
  entreProchesOublie: boolean;
  contexte?: "acompte" | "solde";
}) {
  if (reel === prevu) return null;
  return (
    <p className="mt-1 text-xs font-medium text-red-600">
      {euros(reel)} € au lieu de {euros(prevu)} € → raison :{" "}
      {entreProchesOublie
        ? "rattrapage de l'oubli « Entre proches »"
        : `montant ${contexte === "solde" ? "du solde" : "de l'acompte"} ajusté`}
    </p>
  );
}

export const INTEGRAL_MODES = [
  { key: "rdv", label: "Rendez-vous paiement planifié", className: "border-blue-300 bg-blue-50 text-blue-700" },
  { key: "activite_eur", label: "Paiement à la première activité en €", className: "border-orange-300 bg-orange-50 text-orange-700" },
  { key: "activite_egp", label: "Paiement à la première activité en EGP", className: "border-orange-300 bg-orange-50 text-orange-700" },
  { key: "activite_mixte", label: "Paiement à la première activité — € + EGP", className: "border-orange-300 bg-orange-50 text-orange-700" },
  { key: "paypal", label: "Paiement via PayPal", className: "border-orange-300 bg-orange-50 text-orange-700" },
  { key: "virement", label: "Paiement par virement bancaire", className: "border-orange-300 bg-orange-50 text-orange-700" },
  { key: "cb", label: "Paiement par CB", className: "border-orange-300 bg-orange-50 text-orange-700" },
] as const;

// Réexporté pour ne pas casser les imports existants — la liste, les
// libellés et le calcul des frais carte vivent dans lib/paiementRdv.ts,
// partagé avec Suivis, le Planning et le tableau de bord.
export { RDV_MODES } from "@/lib/paiementRdv";

const INTEGRAL_MODE_SOLDE_MODE: Record<string, string> = {
  activite_eur: "Espèces EUR",
  activite_egp: "Espèces EGP",
  // Déjà géré par paiementStatutKey (resa.ts) → badge "Payé - modes
  // différents", pas besoin d'une nouvelle clé de statut dédiée.
  activite_mixte: "Modes différents",
  paypal: "PayPal",
  virement: "Virement bancaire",
  cb: "Carte bleue",
};

// Le flux de règlement (RDV planifié / à la première activité en €-EGP /
// PayPal / virement / CB) est identique qu'on règle le séjour en intégral
// ou seulement le reste après un acompte — seul le montant à couvrir change.
export function PaiementResteFlow({
  client,
  onChange,
  reservations,
  resaOptions,
  resaTarifs,
  paiementsEtapes,
  montantACouvrir,
  clientHotels = [],
  totalSejour,
  montantActiviteAttenduPrevu,
  montantActiviteAttenduReel,
  confirm,
  toast,
  isDirection = false,
  onEncaissementDifferent,
  onUpdateReservation,
}: {
  client: Client;
  onChange: (patch: Partial<Client>) => void;
  reservations: Reservation[];
  // Badge de paiement indépendant par activité (voir resa.ts/paiementBadge)
  // — jamais déduit à nouveau de client.solde_*, donc à stamper à part sur
  // chaque activité retenue quand on marque le solde payé.
  onUpdateReservation: (id: string, patch: Partial<Reservation>) => void;
  resaOptions: Record<string, ReservationOption[]>;
  resaTarifs: Record<string, ReservationTarif[]>;
  paiementsEtapes: PaiementEtape[];
  montantACouvrir: number;
  // Étapes du circuit multi-hôtels : le RDV affiche l'hôtel du jour, pas
  // un client.hotel resté vide quand le séjour passe par plusieurs hôtels.
  clientHotels?: ClientHotel[];
  // Total du séjour au moment où le solde est marqué payé — figé dans
  // client.solde_montant pour que paiementProgress puisse ensuite détecter
  // qu'une activité ajoutée après coup a fait grossir le total (voir
  // resa.ts) sans se faire tromper par un solde_paye qui date d'avant.
  totalSejour: number;
  // Montant attendu à l'activité de collecte, avant/après ajustement de
  // l'acompte, SANS déduire ce qui est déjà réglé — sert uniquement à
  // signaler durablement l'écart ("604€ au lieu de 600€"), même une fois
  // le solde complètement réglé (contrairement à montantACouvrir qui
  // retombe à 0 dans ce cas). Égaux à montantACouvrir si non fournis.
  montantActiviteAttenduPrevu?: number;
  montantActiviteAttenduReel?: number;
  confirm: ReturnType<typeof useConfirm>;
  toast: ReturnType<typeof useToast>;
  isDirection?: boolean;
  onEncaissementDifferent: (prefill: {
    montant: number;
    mode: string;
    date?: string;
    activiteId?: string | null;
  }) => void;
}) {
  const montantAttenduPrevu = montantActiviteAttenduPrevu ?? montantACouvrir;
  const montantAttenduReel = montantActiviteAttenduReel ?? montantACouvrir;
  const [showActivityPicker, setShowActivityPicker] = useState(false);
  // Marquer le solde payé change le badge de TOUTES les activités d'un coup
  // (un seul solde par client) — cette étape montre ce qui va changer avant
  // d'appliquer quoi que ce soit (voir SoldePayeConfirmModal, demande de
  // Mélanie du 14/09).
  const [soldePayeConfirm, setSoldePayeConfirm] = useState<{
    label: string;
    key: StatutPaiementKey;
    patch: Partial<Client>;
    // false pour "RDV planifié" : rien n'est encore réglé, l'avertissement
    // "sera considéré comme réglé" (reprise en attente) n'a pas lieu d'être.
    warnReprise?: boolean;
  } | null>(null);
  const [egpModal, setEgpModal] = useState<{ r: Reservation; rate: number } | null>(null);
  // Répartition € + EGP saisie librement par l'employée (montants
  // indépendants, pas liés par un taux) — le taux n'est ici affiché qu'à
  // titre indicatif pour comparer au total attendu, jamais utilisé pour
  // recalculer l'un des deux montants à la place de l'autre.
  const [mixteModal, setMixteModal] = useState<{ r: Reservation; eur: string; egp: string; rate: number } | null>(
    null
  );
  // "Marquer encaissé" demande la date où le client a réellement payé —
  // souvent pas le jour où l'employée clique (elle rattrape parfois un
  // paiement de plusieurs jours plus tôt) — plutôt que de figer todayStr()
  // en silence. montant/montantDifferent/entreProchesOublie reproduisent
  // exactement "Montant de l'acompte différent ?" côté solde (voir
  // clickMontantAcompteDifferent dans client-steps.tsx) — un solde réglé en
  // PayPal peut lui aussi perdre des frais.
  const [encaisseDateModal, setEncaisseDateModal] = useState<{
    mode: string;
    date: string;
    time: string;
    step: "choix" | "date";
    montantDifferent: boolean;
    montant: string;
    entreProchesOublie: boolean;
  } | null>(null);
  // Frais standards PayPal (paiement "biens et services", pas "Entre
  // proches") : 2,9 % + 0,35 € — même formule que côté acompte
  // (calculerMontantSansEntreProches dans client-steps.tsx).
  const calculerMontantSansEntreProches = (montant: number) =>
    Math.round((montant - (montant * 0.029 + 0.35)) * 100) / 100;

  const assigneSelectValue = (ASSIGNE_A_OPTIONS as readonly string[]).includes(client.solde_assigne_a)
    ? client.solde_assigne_a
    : client.solde_assigne_a
      ? "Autre"
      : "";

  const validerRdv = async () => {
    if (!client.solde_date || !client.solde_rdv_heure || !client.solde_assigne_a) {
      toast("Renseigne la date, l'heure et la personne assignée avant de valider.");
      return;
    }
    // Relecture explicite du montant avant de planifier — un total mal
    // recalculé (options oubliées, activité ajoutée entre-temps...) doit se
    // voir ici plutôt que d'être découvert le jour du rendez-vous (demande
    // de Mélanie, 17/09, suite au montant faux affiché sur Clémentine ROBIN
    // dans Suivis > RDV paiements).
    const ok = await confirm({
      title: "Confirmer ce rendez-vous de paiement",
      message: `${euros(montantAEncaisser(montantACouvrir, client.solde_mode))} € à régler le ${fmtDateDMY(
        client.solde_date
      )} à ${client.solde_rdv_heure}, avec ${client.solde_assigne_a}${
        estPaiementCb(client.solde_mode)
          ? ` (${euros(montantACouvrir)} € + ${euros(fraisCb(montantACouvrir))} € de frais carte)`
          : ""
      }. Ce montant est-il correct ?`,
      confirmLabel: "Oui, planifier ce RDV",
      cancelLabel: "Non, vérifier",
    });
    if (!ok) return;
    const mode = RDV_MODES.includes(client.solde_mode as (typeof RDV_MODES)[number])
      ? client.solde_mode
      : RDV_MODES[0];
    // Un RDV planifié change potentiellement le badge de toutes les
    // activités actives du dossier (un seul solde par client) — même étape
    // de confirmation que pour "marquer payé", pour ne rien changer en
    // silence (demande de Mélanie, 17/09).
    setSoldePayeConfirm({
      label: "RDV paiement planifié",
      key: "rdv_planifie",
      patch: { solde_rdv_valide: true, solde_mode: mode },
      warnReprise: false,
    });
  };

  // Marquer le solde encaissé (RDV finalisé, ou activité désignée) déclare
  // tout le séjour payé — y compris l'acompte, qui n'est jamais recompté
  // séparément (règle du solde unique). Si l'acompte est resté "en attente"
  // à ce moment-là, on prévient avant de continuer : sans ça, un acompte
  // PayPal jamais réellement encaissé se retrouve compté comme payé partout
  // (badges, résumé) sans que personne ne l'ait vraiment vérifié.
  const confirmerAcompteInclus = async () => {
    if (!soldeInclutAcompteImpaye(client)) return true;
    return confirm({
      title: "L'acompte n'a pas encore été marqué encaissé",
      message: `L'acompte de ${euros(client.acompte_montant)} € (${client.acompte_mode}) est toujours "en attente". En continuant, tout le séjour — acompte compris — sera considéré comme payé partout dans le dossier. Le montant collecté couvre-t-il bien aussi cet acompte ?`,
      confirmLabel: "Oui, l'acompte est inclus",
      cancelLabel: "Non, annuler",
    });
  };

  const finaliserRdv = async () => {
    if (!(await confirmerAcompteInclus())) return;
    setSoldePayeConfirm({
      label: "Payé - rendez-vous paiement finalisé",
      key: MODE_TO_PAIEMENT_STATUT_KEY[client.solde_mode] || "paye_eur",
      patch: {
        solde_paye: true,
        solde_rdv_finalise: true,
        solde_montant: totalSejour,
        // Fige le montant réellement couvert par ce RDV finalisé — sinon
        // une étape ajoutée plus tard pour une tout autre activité se
        // soustrait du total figé ci-dessus et fait "disparaître" ce qui
        // a déjà été réglé ici (même bug que marquerEncaisse, voir
        // paiementProgress dans resa.ts).
        solde_montant_recu: montantACouvrir,
        // Les frais carte sont encaissés en plus du solde, jamais
        // mélangés au prix des activités : ils partent dans leur propre
        // colonne et ressortent en ligne séparée du résumé des
        // paiements. Remis à 0 si le RDV n'est finalement pas réglé par
        // carte, pour ne pas laisser traîner des frais d'un choix
        // précédent.
        solde_frais_cb: estPaiementCb(client.solde_mode) ? fraisCb(montantACouvrir) : 0,
      },
    });
  };

  const validerDatePaiement = () => {
    if (!client.solde_date) {
      toast("Renseigne la date de paiement avant de valider.");
      return;
    }
    onChange({ solde_rdv_valide: true, solde_mode: INTEGRAL_MODE_SOLDE_MODE[client.paiement_integral_mode] });
  };

  const marquerEncaisse = async (
    mode: string,
    date: string,
    montantRecu: number,
    entreProchesOublie: boolean,
    time?: string
  ) => {
    if (!(await confirmerAcompteInclus())) return;
    setSoldePayeConfirm({
      label: `Payé - ${mode}`,
      key: MODE_TO_PAIEMENT_STATUT_KEY[mode] || "paye_eur",
      patch: {
        solde_paye: true,
        solde_mode: mode,
        solde_rdv_finalise: false,
        solde_date: date,
        // solde_montant reste le total du séjour (sert à détecter une
        // activité ajoutée après coup) — solde_montant_recu garde la trace du
        // montant réellement encaissé quand il diffère.
        solde_montant: totalSejour,
        solde_montant_recu: montantRecu,
        solde_entre_proches_oublie: entreProchesOublie,
        solde_encaisse_ts: mode === "PayPal" && time ? new Date(`${date}T${time}:00`).toISOString() : null,
      },
    });
  };

  const CARTE_PAIEMENT_RESET: Partial<Client> = {
    solde_rdv_valide: false,
    solde_paye: false,
    solde_rdv_finalise: false,
    solde_rdv_heure: "",
    // solde_rdv_lieu oublié ici auparavant : s'il contenait une valeur,
    // paiementStatutKey (resa.ts) continuait de détecter "rdv_planifie"
    // rien qu'avec ce champ, faisant réapparaître le client dans Suivis >
    // RDV paiements juste après l'avoir "supprimé".
    solde_rdv_lieu: "",
    solde_activite_id: null,
    solde_mode: "Espèces EUR",
    solde_montant: 0,
    // Un RDV supprimé ne laisse pas derrière lui les frais carte du RDV
    // précédent.
    solde_frais_cb: 0,
    paiement_integral_mode: "",
  };

  // Réservé à direction (voir isDirection ci-dessous) : suppression sans
  // trace, pour un vrai cas d'erreur de saisie. Confirmation ajoutée le
  // 2026-09-20 suite à une disparition de RDV paiement sans qu'on sache si
  // quelqu'un avait cliqué ce bouton par erreur — auparavant aucune
  // confirmation ne protégeait ce geste irréversible.
  const supprimerCartePaiement = async () => {
    const ok = await confirm({
      title: "Supprimer ce paiement ?",
      message:
        "Cette action efface le rendez-vous/mode de paiement sans laisser de trace dans la fiche. Si le client annule simplement ce RDV, préfère plutôt \"Annuler\" pour garder une trace.",
      confirmLabel: "Oui, supprimer",
      cancelLabel: "Non",
    });
    if (!ok) return;
    onChange(CARTE_PAIEMENT_RESET);
  };

  // Ouvert aux non-direction ("les filles") : même effet sur le dossier
  // (le client ressort de Suivis > RDV paiements) mais une ligne reste dans
  // les commentaires de la fiche pour qu'on sache ce qui a été annulé et
  // quand — demande de Mélanie du 2026-09-20, suite à une disparition de RDV
  // paiement sans trace ni auteur retrouvable.
  const annulerCartePaiement = async () => {
    const ok = await confirm({
      title: "Annuler ce paiement ?",
      message: "Le rendez-vous/mode de paiement en cours sera retiré des Suivis. Une trace en sera gardée dans la fiche.",
      confirmLabel: "Oui, annuler",
      cancelLabel: "Non",
    });
    if (!ok) return;
    const trace =
      client.solde_rdv_heure || client.solde_rdv_lieu
        ? `RDV paiement — ${fmtDateDMY(client.solde_date)} à ${client.solde_rdv_heure || "—"} (${client.solde_rdv_lieu || "—"})`
        : `Mode de paiement "${client.solde_mode || client.paiement_integral_mode || "—"}"`;
    onChange({
      ...CARTE_PAIEMENT_RESET,
      commentaires: [client.commentaires, `🚫 ${trace} annulé le ${todayStr()}.`].filter(Boolean).join("\n"),
    });
  };

  const sortedByDate = [...reservations]
    .filter((r) => r.date_debut)
    .sort((a, b) => (a.date_debut || "").localeCompare(b.date_debut || ""));

  // Assigne directement l'activité choisie — un clic dans la liste (qu'elle
  // soit la seule datée ou choisie parmi plusieurs) est déjà un choix
  // délibéré, inutile de redemander confirmation juste après (ça faisait
  // perdre un clic à chaque fois que ce n'était pas la 1ère activité datée).
  const assignerActivite = (r: Reservation, key: string) => {
    setShowActivityPicker(false);
    if (key === "activite_egp") {
      getEurToEgpRate().then((rate) => setEgpModal({ r, rate: rate || client.egp_taux || 0 }));
    } else if (key === "activite_mixte") {
      // Pré-rempli avec tout le montant en € et rien en EGP — l'employée
      // ajuste ensuite librement la répartition réelle (voir mixteModal).
      getEurToEgpRate().then((rate) =>
        setMixteModal({ r, eur: String(montantACouvrir), egp: "0", rate: rate || client.egp_taux || 0 })
      );
    } else {
      onChange({
        solde_activite_id: r.id,
        solde_mode: "Espèces EUR",
        solde_rdv_valide: true,
        // Un ancien mode "RDV" laissait ces champs remplis — sans ce reset,
        // le client restait détecté comme "RDV paiement" (Suivis, Dashboard)
        // pour toujours, même une fois passé sur "paiement à l'activité"
        // (vécu sur Joël Marin : mode "à l'activité" mais toujours listé en
        // RDV paiement à cause d'un solde_rdv_heure/lieu jamais effacé).
        solde_rdv_heure: "",
        solde_rdv_lieu: "",
      });
      // Même geste que confirmerReprise/marquerRepriseRegleeGlobal : le badge
      // indépendant par activité (r.paiement_statut) doit refléter tout de
      // suite où/comment le solde sera collecté, sans attendre qu'on vienne
      // le changer à la main dans le menu déroulant (vécu sur Aurélie PRIEM,
      // badge resté sur "En attente" — demande de Mélanie, 2026-12-13).
      onUpdateReservation(r.id, { paiement_statut: "activite_eur" });
    }
  };

  const selectActiviteMode = (key: string) => {
    // Ne change le mode que si une activité a bien pu être assignée — sinon
    // le mode affiché ("à l'activité") ne correspond à aucune activité
    // réelle (solde_activite_id resterait vide), ce qui a déjà produit un
    // état incohérent en prod.
    if (sortedByDate.length === 0) {
      toast("Aucune activité datée pour l'instant.");
      return;
    }
    onChange({ paiement_integral_mode: key });
    // Une seule activité datée : rien à choisir, on l'assigne directement.
    // Plusieurs : on montre la liste tout de suite (pas de confirmation
    // intermédiaire sur la 1ère activité avant de pouvoir en choisir une
    // autre).
    if (sortedByDate.length === 1) {
      assignerActivite(sortedByDate[0], key);
    } else {
      setShowActivityPicker(true);
    }
  };

  return (
    <div className="mt-3 space-y-3">
      <div className="flex flex-wrap gap-2">
        {INTEGRAL_MODES.filter(
          (m) => !client.paiement_integral_mode || client.paiement_integral_mode === m.key
        ).map((m) => (
          <button
            key={m.key}
            type="button"
            onClick={() => {
              if (client.paiement_integral_mode === m.key) {
                onChange({
                  paiement_integral_mode: "",
                  solde_rdv_heure: "",
                  solde_rdv_lieu: "",
                  solde_rdv_valide: false,
                  solde_activite_id: null,
                  solde_mixte_eur: 0,
                  solde_mixte_egp: 0,
                });
                setShowActivityPicker(false);
                return;
              }
              if (m.key === "activite_eur" || m.key === "activite_egp" || m.key === "activite_mixte") {
                selectActiviteMode(m.key);
              } else if (m.key === "rdv") {
                onChange({
                  paiement_integral_mode: m.key,
                  solde_rdv_heure: "",
                  solde_rdv_lieu: "",
                  solde_rdv_valide: false,
                  solde_activite_id: null,
                });
              } else {
                // PayPal/virement/CB : rien à planifier avant coup — pas de
                // date à demander tant que ce n'est pas réellement encaissé
                // (ça n'avait pas de sens de la demander avant, contrairement
                // à un RDV paiement qui lui a une vraie date prévue —
                // remarque de Mélanie, 2026-10-12). Le choix du mode suffit à
                // activer le rappel "waiting" ; la date ne sera demandée
                // qu'au moment de cliquer "encaissé".
                onChange({
                  paiement_integral_mode: m.key,
                  solde_mode: INTEGRAL_MODE_SOLDE_MODE[m.key],
                  solde_rdv_heure: "",
                  solde_rdv_lieu: "",
                  solde_rdv_valide: true,
                  solde_activite_id: null,
                  // Efface une éventuelle date restée d'un essai précédent —
                  // sinon elle s'affichait comme si le paiement était prévu
                  // (ou pire, pré-remplissait la date au moment de cliquer
                  // "encaissé" plus tard, laissant croire à tort que l'argent
                  // avait été reçu à cette date-là). Remarque de Mélanie,
                  // 2026-10-12.
                  solde_date: null,
                });
              }
            }}
            className={`rounded-full border px-3 py-1.5 text-xs font-medium ${
              client.paiement_integral_mode === m.key
                ? m.className
                : "border-neutral-300 text-neutral-500"
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {client.paiement_integral_mode === "rdv" && (
        <div className="rounded-md border border-blue-200 bg-blue-50/40 p-3">
          {!client.solde_rdv_valide ? (
            <>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Date du RDV paiement">
                  <input
                    type="date"
                    value={client.solde_date ?? ""}
                    onChange={(e) => onChange({ solde_date: e.target.value || null })}
                    className="input"
                  />
                </Field>
                <Field label="Heure">
                  <input
                    type="time"
                    value={client.solde_rdv_heure}
                    onChange={(e) => onChange({ solde_rdv_heure: e.target.value })}
                    className="input"
                  />
                </Field>
                <Field label="Moyen de paiement">
                  <select
                    value={RDV_MODES.includes(client.solde_mode as (typeof RDV_MODES)[number]) ? client.solde_mode : RDV_MODES[0]}
                    onChange={(e) => onChange({ solde_mode: e.target.value })}
                    className="input"
                  >
                    {RDV_MODES.map((m) => (
                      <option key={m} value={m}>
                        {RDV_MODE_LABELS[m]}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Assigné à">
                  <select
                    value={assigneSelectValue}
                    onChange={(e) =>
                      onChange({
                        solde_assigne_a: e.target.value === "Autre" ? "" : e.target.value,
                      })
                    }
                    className="input"
                  >
                    <option value="">Choisir…</option>
                    {ASSIGNE_A_OPTIONS.map((o) => (
                      <option key={o}>{o}</option>
                    ))}
                  </select>
                </Field>
                {assigneSelectValue === "Autre" && (
                  <Field label="Préciser le nom">
                    <input
                      value={client.solde_assigne_a}
                      onChange={(e) => onChange({ solde_assigne_a: e.target.value })}
                      className="input"
                    />
                  </Field>
                )}
              </div>
              <button
                onClick={validerRdv}
                className="mt-3 rounded-md bg-[#171717] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90"
              >
                Valider
              </button>
            </>
          ) : (
            <div className="flex items-center justify-between gap-3">
              <div className="text-sm text-neutral-700">
                <p className="font-medium text-[#171717]">
                  RDV paiement — {fmtDateDMY(client.solde_date)} à {client.solde_rdv_heure}
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  <span className="rounded-full bg-[#fafafa] px-2 py-0.5 text-xs text-[#171717]">
                    ⌂ {hotelDuRdv(clientHotels, client) || "—"}
                  </span>
                  <span className="rounded-full bg-[#C9973E]/20 px-2 py-0.5 text-xs text-[#666666]">
                    👤 {client.solde_assigne_a}
                  </span>
                  <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs text-blue-700">
                    {libelleModeRdv(client.solde_mode) || "—"}
                  </span>
                  <span className="rounded-full bg-[#171717] px-2 py-0.5 text-xs font-semibold text-white">
                    {euros(montantAEncaisser(montantACouvrir, client.solde_mode))} € à régler
                  </span>
                  {/* Le terminal se prend en partant : le rappel doit se
                      voir sur le RDV lui-même, pas seulement dans le
                      moyen de paiement (Mélanie, 2026-12-16). */}
                  {estPaiementCb(client.solde_mode) && (
                    <span className="rounded-full bg-amber-400 px-2 py-0.5 text-xs font-bold text-[#171717]">
                      {BADGE_TERMINAL_CB}
                    </span>
                  )}
                </div>
                {estPaiementCb(client.solde_mode) && montantACouvrir > 0 && (
                  <p className="mt-1.5 text-xs text-neutral-600">
                    {euros(montantACouvrir)} € de solde + {euros(fraisCb(montantACouvrir))} € de
                    frais carte (3 %)
                  </p>
                )}
                <EcartAcompteLine
                  reel={montantAttenduReel}
                  prevu={montantAttenduPrevu}
                  entreProchesOublie={client.acompte_entre_proches_oublie}
                />
              </div>
              <div className="flex flex-shrink-0 items-center gap-2">
                <EncaisseButton
                  paye={client.solde_paye}
                  onMarquer={finaliserRdv}
                  onAnnuler={() =>
                    onChange({
                      solde_paye: false,
                      solde_rdv_finalise: false,
                      solde_mode: "",
                      solde_frais_cb: 0,
                    })
                  }
                  onDifferent={() =>
                    onEncaissementDifferent({ montant: montantACouvrir, mode: client.solde_mode || RDV_MODES[0] })
                  }
                  marquerLabel="Rendez-vous finalisé"
                />
                {isDirection ? (
                  <button
                    onClick={supprimerCartePaiement}
                    title="Supprimer"
                    className="p-1 text-red-500 hover:text-red-600"
                  >
                    🗑
                  </button>
                ) : (
                  <button
                    onClick={annulerCartePaiement}
                    className="whitespace-nowrap text-[10px] font-medium text-neutral-500 underline hover:text-neutral-700"
                  >
                    Annuler
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {client.paiement_integral_mode &&
        client.paiement_integral_mode !== "rdv" &&
        client.paiement_integral_mode !== "activite_eur" &&
        client.paiement_integral_mode !== "activite_egp" &&
        client.paiement_integral_mode !== "activite_mixte" &&
        (() => {
          const modeInfo = INTEGRAL_MODES.find((m) => m.key === client.paiement_integral_mode)!;
          const soldeMode = INTEGRAL_MODE_SOLDE_MODE[client.paiement_integral_mode];
          return (
            <div className="rounded-md border border-orange-200 bg-orange-50/40 p-3">
              {!client.solde_rdv_valide ? (
                <>
                  <Field label="Date de paiement">
                    <input
                      type="date"
                      value={client.solde_date ?? ""}
                      onChange={(e) => onChange({ solde_date: e.target.value || null })}
                      className="input max-w-[200px]"
                    />
                  </Field>
                  <button
                    onClick={validerDatePaiement}
                    className="mt-3 rounded-md bg-[#171717] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90"
                  >
                    Valider
                  </button>
                </>
              ) : (
                <div className="flex items-center justify-between gap-3">
                  <div className="text-sm text-neutral-700">
                    <p className="font-medium text-[#171717]">
                      {modeInfo.label}
                      {client.solde_paye && client.solde_date
                        ? ` — encaissé le ${fmtEncaisseLe(client.solde_date, client.solde_encaisse_ts)}`
                        : client.solde_date
                          ? ` — ${fmtDateDMY(client.solde_date)}`
                          : " — en attente"}
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      <span className="rounded-full bg-orange-100 px-2 py-0.5 text-xs text-orange-700">
                        {soldeMode}
                      </span>
                    </div>
                    <EcartAcompteLine
                      reel={montantAttenduReel}
                      prevu={montantAttenduPrevu}
                      entreProchesOublie={client.acompte_entre_proches_oublie}
                    />
                    {client.solde_montant_recu > 0 && (
                      <EcartAcompteLine
                        reel={client.solde_montant_recu}
                        prevu={montantACouvrir}
                        entreProchesOublie={client.solde_entre_proches_oublie}
                        contexte="solde"
                      />
                    )}
                  </div>
                  <div className="flex flex-shrink-0 items-center gap-2">
                    <EncaisseButton
                      paye={client.solde_paye}
                      onMarquer={() =>
                        setEncaisseDateModal({
                          mode: soldeMode,
                          date: client.solde_date || todayStr(),
                          time: "",
                          step: "choix",
                          montant: String(montantACouvrir),
                          montantDifferent: false,
                          entreProchesOublie: false,
                        })
                      }
                      onAnnuler={() => onChange({ solde_paye: false, solde_mode: "" })}
                      onDifferent={() =>
                        onEncaissementDifferent({
                          montant: montantACouvrir,
                          mode: soldeMode,
                          date: client.solde_date || undefined,
                        })
                      }
                      marquerLabel={`${euros(montantACouvrir)} € encaissés`}
                      onMontantDifferent={() =>
                        setEncaisseDateModal({
                          mode: soldeMode,
                          date: client.solde_date || todayStr(),
                          time: "",
                          step: "choix",
                          montant: String(montantACouvrir),
                          montantDifferent: true,
                          entreProchesOublie: false,
                        })
                      }
                    />
                    {isDirection ? (
                      <button
                        onClick={supprimerCartePaiement}
                        title="Supprimer"
                        className="p-1 text-red-500 hover:text-red-600"
                      >
                        🗑
                      </button>
                    ) : (
                      <button
                        onClick={annulerCartePaiement}
                        className="whitespace-nowrap text-[10px] font-medium text-neutral-500 underline hover:text-neutral-700"
                      >
                        Annuler
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })()}

      {(client.paiement_integral_mode === "activite_eur" ||
        client.paiement_integral_mode === "activite_egp" ||
        client.paiement_integral_mode === "activite_mixte") &&
        (() => {
          const modeInfo = INTEGRAL_MODES.find((m) => m.key === client.paiement_integral_mode)!;
          const soldeMode = INTEGRAL_MODE_SOLDE_MODE[client.paiement_integral_mode];
          const estMixte = client.paiement_integral_mode === "activite_mixte";
          const chosenResa = reservations.find((r) => r.id === client.solde_activite_id) || null;

          if (showActivityPicker || (!client.solde_rdv_valide && !chosenResa)) {
            return (
              <div className="rounded-md border border-orange-200 bg-orange-50/40 p-3">
                <p className="mb-2 text-sm font-medium text-neutral-700">
                  Choisir l&apos;activité pour ce paiement
                </p>
                {sortedByDate.length === 0 && (
                  <p className="text-sm text-neutral-400">Aucune activité datée pour l&apos;instant.</p>
                )}
                <div className="space-y-1.5">
                  {sortedByDate.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => assignerActivite(r, client.paiement_integral_mode)}
                      className="flex w-full items-center justify-between rounded-md border border-neutral-200 bg-white px-3 py-2 text-left text-sm hover:border-[#171717]"
                    >
                      <span className="text-[#171717]">{r.nom_activite || "Activité sans nom"}</span>
                      <span className="font-amounts text-xs text-neutral-500">
                        {fmtDateDMY(r.date_debut)}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            );
          }

          if (!chosenResa) return null;

          return (
            <div className="rounded-md border border-orange-200 bg-orange-50/40 p-3">
              <div className="flex items-center justify-between gap-3">
                <div className="text-sm text-neutral-700">
                  <p className="font-medium text-[#171717]">
                    {modeInfo.label} — {chosenResa.nom_activite || "Activité sans nom"} (
                    {fmtDateDMY(chosenResa.date_debut)})
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {estMixte ? (
                      <>
                        <span className="rounded-full bg-orange-100 px-2 py-0.5 text-xs text-orange-700">
                          {euros(client.solde_mixte_eur)} € cash
                        </span>
                        <span className="rounded-full bg-orange-100 px-2 py-0.5 text-xs text-orange-700">
                          {client.solde_mixte_egp.toLocaleString("fr-FR")} EGP cash
                        </span>
                      </>
                    ) : (
                      <span className="rounded-full bg-orange-100 px-2 py-0.5 text-xs text-orange-700">
                        {soldeMode}
                      </span>
                    )}
                  </div>
                  {estMixte && (
                    <button
                      type="button"
                      onClick={() =>
                        setMixteModal({
                          r: chosenResa,
                          eur: String(client.solde_mixte_eur),
                          egp: String(client.solde_mixte_egp),
                          rate: client.egp_taux || 0,
                        })
                      }
                      className="mt-1 text-xs font-medium text-neutral-500 underline hover:text-neutral-700"
                    >
                      Modifier la répartition
                    </button>
                  )}
                  <EcartAcompteLine
                    reel={montantAttenduReel}
                    prevu={montantAttenduPrevu}
                    entreProchesOublie={client.acompte_entre_proches_oublie}
                  />
                </div>
                <div className="flex flex-shrink-0 items-center gap-2">
                  <EncaisseButton
                    paye={client.solde_paye}
                    onMarquer={() =>
                      setEncaisseDateModal({
                        mode: soldeMode,
                        date: chosenResa.date_debut || todayStr(),
                        time: "",
                        step: "choix",
                        montant: String(montantACouvrir),
                        montantDifferent: false,
                        entreProchesOublie: false,
                      })
                    }
                    onAnnuler={() => onChange({ solde_paye: false, solde_mode: "" })}
                    onDifferent={() =>
                      onEncaissementDifferent({
                        montant: montantACouvrir,
                        mode: soldeMode,
                        activiteId: chosenResa.id,
                      })
                    }
                    marquerLabel={
                      estMixte
                        ? `${euros(client.solde_mixte_eur)} € + ${client.solde_mixte_egp.toLocaleString("fr-FR")} EGP encaissés ici`
                        : `${euros(montantACouvrir)} € encaissés ici`
                    }
                    // Le mixte a déjà "Modifier la répartition" (€+EGP)
                    // au-dessus — ce raccourci ne concerne que le montant
                    // simple en €/EGP, jamais la répartition mixte.
                    onMontantDifferent={
                      estMixte
                        ? undefined
                        : () =>
                            setEncaisseDateModal({
                              mode: soldeMode,
                              date: client.solde_paye ? client.solde_date || todayStr() : chosenResa.date_debut || todayStr(),
                              time: "",
                              step: "choix",
                              montant: String(
                                client.solde_paye && client.solde_montant_recu > 0
                                  ? client.solde_montant_recu
                                  : montantACouvrir
                              ),
                              montantDifferent: true,
                              entreProchesOublie: client.solde_entre_proches_oublie,
                            })
                    }
                  />
                  {isDirection ? (
                    <button
                      onClick={supprimerCartePaiement}
                      title="Supprimer"
                      className="p-1 text-red-500 hover:text-red-600"
                    >
                      🗑
                    </button>
                  ) : (
                    <button
                      onClick={annulerCartePaiement}
                      className="whitespace-nowrap text-[10px] font-medium text-neutral-500 underline hover:text-neutral-700"
                    >
                      Annuler
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })()}

      {encaisseDateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div className="w-full max-w-sm rounded-[6px] border border-[#eaeaea] bg-white p-6">
            <h2 className="font-heading mb-2 text-lg font-semibold text-[#171717]">
              Marquer le montant encaissé
            </h2>
            {encaisseDateModal.step === "choix" ? (
              <>
                <p className="mb-4 text-sm text-neutral-600">
                  Marquer ce paiement encaissé à la date d&apos;aujourd&apos;hui ?
                </p>
                <div className="mb-4">
                  {encaisseDateModal.montantDifferent ? (
                    <>
                      <Field label="Montant réellement reçu (€)">
                        <input
                          type="number"
                          value={encaisseDateModal.montant}
                          onChange={(e) =>
                            setEncaisseDateModal({ ...encaisseDateModal, montant: e.target.value })
                          }
                          className="input"
                        />
                      </Field>
                      {encaisseDateModal.mode === "PayPal" && (
                        <label className="mt-2 flex items-center gap-2 text-xs text-neutral-600">
                          <input
                            type="checkbox"
                            checked={encaisseDateModal.entreProchesOublie}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setEncaisseDateModal({
                                ...encaisseDateModal,
                                entreProchesOublie: checked,
                                montant: checked
                                  ? String(calculerMontantSansEntreProches(montantACouvrir))
                                  : String(montantACouvrir),
                              });
                            }}
                          />
                          Oubli &quot;Entre proches&quot; (frais PayPal déduits)
                        </label>
                      )}
                      {Number(encaisseDateModal.montant) !== montantACouvrir && (
                        <p className="mt-1 text-xs text-orange-600">
                          ⚠ Différent du montant attendu ({euros(montantACouvrir)} €)
                          {encaisseDateModal.entreProchesOublie ? " (frais PayPal estimés)" : ""}.
                        </p>
                      )}
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setEncaisseDateModal({ ...encaisseDateModal, montantDifferent: true })}
                      className="text-xs font-medium text-neutral-500 underline hover:text-neutral-700"
                    >
                      Montant différent ?
                    </button>
                  )}
                </div>
                {encaisseDateModal.mode === "PayPal" && (
                  <div className="mb-4">
                    <Field label="Heure de l'encaissement">
                      <input
                        type="time"
                        value={encaisseDateModal.time}
                        onChange={(e) => setEncaisseDateModal({ ...encaisseDateModal, time: e.target.value })}
                        className="input"
                      />
                    </Field>
                  </div>
                )}
                <div className="flex justify-end gap-2">
                  <button
                    onClick={() => {
                      const montantFinal = Number(encaisseDateModal.montant) || montantACouvrir;
                      marquerEncaisse(
                        encaisseDateModal.mode,
                        todayStr(),
                        montantFinal,
                        encaisseDateModal.entreProchesOublie,
                        encaisseDateModal.time
                      );
                      setEncaisseDateModal(null);
                    }}
                    className="rounded-md bg-[#171717] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90"
                  >
                    Oui, encaissé aujourd&apos;hui
                  </button>
                  <button
                    onClick={() => setEncaisseDateModal({ ...encaisseDateModal, step: "date" })}
                    className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm text-neutral-600 hover:bg-neutral-50"
                  >
                    Non, une autre date
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="mb-4">
                  {encaisseDateModal.montantDifferent ? (
                    <>
                      <Field label="Montant réellement reçu (€)">
                        <input
                          type="number"
                          value={encaisseDateModal.montant}
                          onChange={(e) =>
                            setEncaisseDateModal({ ...encaisseDateModal, montant: e.target.value })
                          }
                          className="input"
                        />
                      </Field>
                      {encaisseDateModal.mode === "PayPal" && (
                        <label className="mt-2 flex items-center gap-2 text-xs text-neutral-600">
                          <input
                            type="checkbox"
                            checked={encaisseDateModal.entreProchesOublie}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setEncaisseDateModal({
                                ...encaisseDateModal,
                                entreProchesOublie: checked,
                                montant: checked
                                  ? String(calculerMontantSansEntreProches(montantACouvrir))
                                  : String(montantACouvrir),
                              });
                            }}
                          />
                          Oubli &quot;Entre proches&quot; (frais PayPal déduits)
                        </label>
                      )}
                      {Number(encaisseDateModal.montant) !== montantACouvrir && (
                        <p className="mt-1 text-xs text-orange-600">
                          ⚠ Différent du montant attendu ({euros(montantACouvrir)} €)
                          {encaisseDateModal.entreProchesOublie ? " (frais PayPal estimés)" : ""}.
                        </p>
                      )}
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setEncaisseDateModal({ ...encaisseDateModal, montantDifferent: true })}
                      className="text-xs font-medium text-neutral-500 underline hover:text-neutral-700"
                    >
                      Montant différent ?
                    </button>
                  )}
                </div>
                <div className="mb-4 flex gap-2">
                  <Field label="Date d'encaissement">
                    <input
                      type="date"
                      value={encaisseDateModal.date}
                      onChange={(e) => setEncaisseDateModal({ ...encaisseDateModal, date: e.target.value })}
                      className="input"
                    />
                  </Field>
                  {encaisseDateModal.mode === "PayPal" && (
                    <Field label="Heure">
                      <input
                        type="time"
                        value={encaisseDateModal.time}
                        onChange={(e) => setEncaisseDateModal({ ...encaisseDateModal, time: e.target.value })}
                        className="input"
                      />
                    </Field>
                  )}
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    onClick={() => {
                      const montantFinal = Number(encaisseDateModal.montant) || montantACouvrir;
                      marquerEncaisse(
                        encaisseDateModal.mode,
                        encaisseDateModal.date || todayStr(),
                        montantFinal,
                        encaisseDateModal.entreProchesOublie,
                        encaisseDateModal.time
                      );
                      setEncaisseDateModal(null);
                    }}
                    className="rounded-md bg-[#171717] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90"
                  >
                    Valider
                  </button>
                  <button
                    onClick={() => setEncaisseDateModal(null)}
                    className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm text-neutral-600 hover:bg-neutral-50"
                  >
                    Annuler
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {egpModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div className="w-full max-w-sm rounded-[6px] border border-[#eaeaea] bg-white p-6">
            <h2 className="font-heading mb-2 text-lg font-semibold text-[#171717]">
              Confirmer le montant en EGP
            </h2>
            <p className="mb-4 text-sm text-neutral-600">
              Le taux aujourd&apos;hui est à 1€ = {egpModal.rate.toFixed(2)} EGP, soit pour le
              client un total de{" "}
              <strong>{Math.round(montantACouvrir * egpModal.rate).toLocaleString("fr-FR")} EGP</strong>.
              Souhaitez-vous confirmer ?
            </p>
            <div className="mb-4">
              <MontantEgpField
                rate={egpModal.rate}
                onRateChange={(rate) => setEgpModal({ ...egpModal, rate })}
                montantEur={montantACouvrir}
                lockedMontantEur
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => {
                  onChange({
                    solde_activite_id: egpModal.r.id,
                    solde_mode: "Espèces EGP",
                    solde_rdv_valide: true,
                    egp_taux: egpModal.rate,
                    egp_montant: Math.round(montantACouvrir * egpModal.rate),
                  });
                  // Même geste que pour le cash EUR ci-dessus — voir
                  // assignerActivite().
                  onUpdateReservation(egpModal.r.id, { paiement_statut: "activite_egp" });
                  setEgpModal(null);
                }}
                className="rounded-md bg-[#171717] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90"
              >
                Oui, je valide
              </button>
              <button
                onClick={() => setEgpModal(null)}
                className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm text-neutral-600 hover:bg-neutral-50"
              >
                Annuler
              </button>
            </div>
          </div>
        </div>
      )}

      {mixteModal &&
        (() => {
          const eurVal = Number(mixteModal.eur) || 0;
          const egpVal = Number(mixteModal.egp) || 0;
          // Simple repère de cohérence (pas bloquant) : le montant en EGP
          // ramené en € au taux du jour, ajouté à la part en €, devrait
          // retomber proche du total attendu — sans jamais l'imposer, la
          // répartition réelle décidée avec le client prime toujours sur
          // n'importe quelle estimation automatique.
          const equivalentEur = eurVal + (mixteModal.rate > 0 ? egpVal / mixteModal.rate : 0);
          const ecartSignificatif = Math.abs(equivalentEur - montantACouvrir) > 1;
          return (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
              <div className="w-full max-w-sm rounded-[6px] border border-[#eaeaea] bg-white p-6">
                <h2 className="font-heading mb-2 text-lg font-semibold text-[#171717]">
                  Répartition € + EGP
                </h2>
                <p className="mb-4 text-sm text-neutral-600">
                  Total du séjour à couvrir : <strong>{euros(montantACouvrir)} €</strong>. Indique
                  combien le client réglera dans chaque devise à cette activité.
                </p>
                <div className="mb-3 grid grid-cols-2 gap-3">
                  <Field label="Montant en € (cash)">
                    <input
                      type="number"
                      min="0"
                      value={mixteModal.eur}
                      onChange={(e) => setMixteModal({ ...mixteModal, eur: e.target.value })}
                      className="input"
                    />
                  </Field>
                  <Field label="Montant en EGP (cash)">
                    <input
                      type="number"
                      min="0"
                      value={mixteModal.egp}
                      onChange={(e) => setMixteModal({ ...mixteModal, egp: e.target.value })}
                      className="input"
                    />
                  </Field>
                </div>
                <Field label="Taux du jour (1€ =), pour info">
                  <input
                    type="number"
                    step="0.01"
                    value={mixteModal.rate}
                    onChange={(e) => setMixteModal({ ...mixteModal, rate: Number(e.target.value) })}
                    className="input max-w-[140px]"
                  />
                </Field>
                <p className={`mt-2 text-xs ${ecartSignificatif ? "font-medium text-orange-600" : "text-neutral-500"}`}>
                  Soit l&apos;équivalent de {euros(Math.round(equivalentEur * 100) / 100)} € au taux
                  ci-dessus{ecartSignificatif ? ` — écart avec le total attendu (${euros(montantACouvrir)} €)` : ""}.
                </p>
                <div className="mt-4 flex justify-end gap-2">
                  <button
                    disabled={eurVal < 0 || egpVal < 0}
                    onClick={() => {
                      onChange({
                        solde_activite_id: mixteModal.r.id,
                        solde_mode: "Modes différents",
                        solde_rdv_valide: true,
                        solde_mixte_eur: eurVal,
                        solde_mixte_egp: egpVal,
                        egp_taux: mixteModal.rate,
                        solde_rdv_heure: "",
                        solde_rdv_lieu: "",
                      });
                      setMixteModal(null);
                    }}
                    className="rounded-md bg-[#171717] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Valider
                  </button>
                  <button
                    onClick={() => setMixteModal(null)}
                    className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm text-neutral-600 hover:bg-neutral-50"
                  >
                    Annuler
                  </button>
                </div>
              </div>
            </div>
          );
        })()}
      {soldePayeConfirm && (
        <SoldePayeConfirmModal
          client={client}
          reservations={reservations}
          resaOptions={resaOptions}
          resaTarifs={resaTarifs}
          paiementsEtapes={paiementsEtapes}
          newLabel={soldePayeConfirm.label}
          warnReprise={soldePayeConfirm.warnReprise ?? true}
          onCancel={() => setSoldePayeConfirm(null)}
          onConfirm={(activiteIds) => {
            onChange(soldePayeConfirm.patch);
            activiteIds.forEach((id) => onUpdateReservation(id, { paiement_statut: soldePayeConfirm.key }));
            setSoldePayeConfirm(null);
          }}
        />
      )}
    </div>
  );
}
