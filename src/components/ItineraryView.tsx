"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { getCurrentUserNom } from "@/lib/currentUser";
import {
  AssouanVerification,
  Avoir,
  BusEscalation,
  CatalogueItem,
  CatalogueOption,
  CatalogueTarif,
  CatalogueTransfertTarif,
  Client,
  ClientHotel,
  PaiementEtape,
  PaiementPrevu,
  Remboursement,
  Reservation,
  ReservationOption,
  ReservationTarif,
} from "@/lib/types";
import {
  acompteWaitingWarning,
  activitePaiementWarning,
  activiteEnCoursAujourdhui,
  badgeAnnulation,
  chevalChameauBadge,
  quadBuggyBadge,
  cleanActivityTitle,
  isMontgolfiereActivity,
  isDeuxiemeIleOption,
  momentBadge,
  optionsBadge,
  enCoursBadge,
  reductionBadge,
  pointureBadge,
  packBadge,
  paiementWarningLabel,
  siteCaireBadge,
  taxeTransfertManquante,
  volBadge,
  billetUploadPatch,
  isLeCaireEnAvion,
  needsBilletInterneGenerique,
  paiementBadge,
  STATUT_PAIEMENT_OPTIONS,
  participantsFor,
  paxLine,
  resaBreakdown,
  resaTotalMontant,
} from "@/lib/resa";
import AddActivityWizard from "@/components/AddActivityWizard";
import { StatutBadgeSelect } from "@/components/StatutBadgeSelect";
import AnnulerActiviteModal from "@/components/AnnulerActiviteModal";
import AnnulerMontgolfiereModal from "@/components/AnnulerMontgolfiereModal";
import RetirerParticipantsModal from "@/components/RetirerParticipantsModal";
import AjouterRemboursementAvoirModal from "@/components/AjouterRemboursementAvoirModal";
import BilletAvionUpload from "@/components/BilletAvionUpload";
import { buildEgyptActivityBlock } from "@/lib/egyptBlock";
import { useConfirm } from "@/components/ConfirmProvider";
import { useToast } from "@/components/ToastProvider";
import { fmtAnnulationSuffix } from "@/lib/dates";

function euros(n: number) {
  return (Number(n) || 0).toLocaleString("fr-FR");
}
function fmtDateShort(dateStr: string) {
  const d = new Date(dateStr + "T00:00:00");
  return d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
}
function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-neutral-100 py-2 text-sm last:border-b-0">
      <span className="shrink-0 text-neutral-500">{label}</span>
      {/* flex min-w-0 : sans ça, un <select> enfant (ex. statut de paiement)
          ne respecte pas son max-width et fait déborder toute la fiche à
          l'horizontale sur mobile (constaté en vue téléphone). */}
      <span className="flex min-w-0 flex-1 justify-end text-right font-medium text-[#171717]">
        {children}
      </span>
    </div>
  );
}
function fmtDate(dateStr: string) {
  const d = new Date(dateStr + "T00:00:00");
  return d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
}
export default function ItineraryView({
  client,
  reservations,
  resaOptions,
  resaTarifs,
  paiementsEtapes = [],
  paiementsPrevus = [],
  remboursements = [],
  avoirs = [],
  expandedId,
  onToggleExpand,
  onSetPickup,
  onUpdateReservation,
  onDeleteReservation,
  onAddOption,
  onUpdateOption,
  onDeleteOption,
  onAddTarif,
  onUpdateTarif,
  onDeleteTarif,
  onUpdateClient,
  onAddPaiementEtape,
  catalogue,
  catalogueTarifs,
  transfertTarifs,
  catalogueOptions,
  canSeeMargins,
  hotelHorsHurghada,
  hotelVille,
  coutsMap,
  onUpdateCoutReel,
  busEscalations = [],
  onBusEscalation,
  onJourEscalation,
  onAssouanVerification,
  assouanVerifications = [],
}: {
  client: Client;
  reservations: Reservation[];
  resaOptions: Record<string, ReservationOption[]>;
  resaTarifs: Record<string, ReservationTarif[]>;
  paiementsEtapes?: PaiementEtape[];
  paiementsPrevus?: PaiementPrevu[];
  remboursements?: Remboursement[];
  onAddPaiementEtape?: (
    montant: number,
    mode: string,
    date: string,
    note: string,
    activiteNom: string
  ) => void | Promise<void>;
  avoirs?: Avoir[];
  expandedId: string | null;
  onToggleExpand: (id: string | null) => void;
  onSetPickup: (id: string, pickup: string) => void;
  onUpdateReservation: (id: string, patch: Partial<Reservation>) => void;
  onDeleteReservation: (id: string) => void;
  onAddOption: (resaId: string, seed?: { nom: string; prix: number; quantite?: number; prix_compte_ailleurs?: boolean; verrouille?: boolean }) => void;
  onUpdateOption: (resaId: string, optId: string, patch: Partial<ReservationOption>) => void;
  onDeleteOption: (resaId: string, optId: string) => void;
  onAddTarif: (resaId: string, seed?: { label: string; pu: number; quantite?: number }) => void;
  onUpdateTarif: (resaId: string, tarifId: string, patch: Partial<ReservationTarif>) => void;
  onDeleteTarif: (resaId: string, tarifId: string) => void;
  onUpdateClient: (patch: Partial<Client>) => void;
  catalogue: CatalogueItem[];
  catalogueTarifs: Record<string, CatalogueTarif[]>;
  transfertTarifs: Record<string, CatalogueTransfertTarif[]>;
  catalogueOptions: Record<string, CatalogueOption[]>;
  canSeeMargins: boolean;
  hotelHorsHurghada?: boolean;
  hotelVille?: string;
  coutsMap: Record<string, { value: number; source: "manuel" | "estime" }>;
  onUpdateCoutReel: (id: string, value: number, source?: "manuel" | "estime") => void;
  busEscalations?: BusEscalation[];
  onBusEscalation: (nomActivite: string, reservationId: string | null) => Promise<void>;
  onJourEscalation: (
    nomActivite: string,
    reservationId: string,
    dateChoisie: string,
    jourChoisi: string,
    joursDisponibles: string[]
  ) => Promise<void>;
  onAssouanVerification: (nomActivite: string, reservationId: string) => Promise<void>;
  assouanVerifications?: AssouanVerification[];
}) {
  const confirm = useConfirm();
  const toast = useToast();
  // Séjour multi-hôtels (circuit) : chargé ici pour que le bloc équipe
  // Égypte de l'activité ouverte affiche seulement l'hôtel où le client se
  // trouve ce jour-là, pas les trois à la fois (voir hotelEgyptLinePourActivite).
  const [clientHotels, setClientHotels] = useState<ClientHotel[]>([]);
  useEffect(() => {
    const supabase = createClient();
    (async () => {
      const { data } = await supabase
        .from("client_hotels")
        .select("*")
        .eq("client_id", client.id)
        .order("ordre", { ascending: true });
      setClientHotels((data as ClientHotel[]) || []);
    })();
  }, [client.id]);

  const askPickup = (r: Reservation) => {
    const dejaConfirme = !!r.pickup_reel;
    if (!dejaConfirme && !window.confirm("Pick up manquant, voulez-vous ajouter un pick up ?")) return;
    const val = window.prompt("Pick-up réel (heure égyptienne / lieu) :", r.pickup_reel || "");
    if (!val || !val.trim()) return;
    const nouveau = val.trim();
    if (dejaConfirme && nouveau !== r.pickup_reel) {
      const supabase = createClient();
      getCurrentUserNom(supabase).then((parNom) => {
        onUpdateReservation(r.id, {
          pickup_reel: nouveau,
          pickup_reel_precedent: r.pickup_reel,
          pickup_modifie_le: new Date().toISOString(),
          pickup_modifie_par_nom: parNom,
        });
      });
    } else {
      onSetPickup(r.id, nouveau);
    }
  };

  const [voirAnnulees, setVoirAnnulees] = useState(false);
  // Le clic sur une activité ouvre d'abord son résumé (comme la vue
  // Réservations) — cliquer dessus ensuite ouvre l'édition complète pour
  // changer ce qu'il faut, puis "Valider" ramène au résumé mis à jour.
  const [editingExpanded, setEditingExpanded] = useState(false);
  const [annulerActiviteId, setAnnulerActiviteId] = useState<string | null>(null);
  const [rembAvoirActiviteId, setRembAvoirActiviteId] = useState<string | null>(null);
  const [montgolfiereActiviteId, setMontgolfiereActiviteId] = useState<string | null>(null);
  const [retirerParticipantsActiviteId, setRetirerParticipantsActiviteId] = useState<string | null>(null);
  // Suggestion de coût prestataire (Direction uniquement) — calculée à la
  // demande via l'API serveur, jamais automatiquement : la saisie reste
  // entièrement manuelle et modifiable, ce n'est qu'un point de départ
  // (demande de Mélanie, 2026-10-19).
  const [coutSuggestionLoading, setCoutSuggestionLoading] = useState(false);
  const [coutSuggestionAvertissements, setCoutSuggestionAvertissements] = useState<string[]>([]);
  const [egyptOpen, setEgyptOpen] = useState(false);
  const [egyptEditing, setEgyptEditing] = useState(false);
  const [copiedEgypt, setCopiedEgypt] = useState(false);
  // Le texte pré-rempli reste modifiable avant l'envoi (demande de Mélanie,
  // 2026-09-17), et la modification est conservée dans
  // reservations.egypt_block_note (demande du 2026-09-18 : la première
  // version ne gardait la saisie qu'en état React local, perdue au moindre
  // changement d'activité ou rechargement) — undefined tant que l'employée
  // n'a rien touché, auquel cas on affiche/copie directement le texte
  // recalculé plus bas.
  const [egyptBlockEdite, setEgyptBlockEdite] = useState<string | undefined>(undefined);
  useEffect(() => {
    setEditingExpanded(false);
    setEgyptOpen(false);
    const r = reservations.find((res) => res.id === expandedId);
    setEgyptBlockEdite(r?.egypt_block_note || undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expandedId]);
  const nbAnnulees = reservations.filter((r) => r.statut_resa === "Annulée").length;
  const reservationsAffichees = voirAnnulees
    ? reservations
    : reservations.filter((r) => r.statut_resa !== "Annulée");

  const renderCard = (r: Reservation, day?: string) => {

    const total = resaTotalMontant(r, client, resaOptions[r.id] || [], resaTarifs[r.id] || []);
    // Le badge de paiement global (solde/acompte) n'a pas de sens pour une
    // activité annulée — il resterait "Payé" même sur une activité jamais
    // réglée (ex. ajoutée après coup, annulée avant d'être payée sur
    // place). On affiche plutôt ce qui a été tranché à l'annulation.
    const badge =
      r.statut_resa === "Annulée"
        ? badgeAnnulation(r, remboursements)
        : paiementBadge(client, r, reservations, resaOptions, resaTarifs, paiementsEtapes);
    const paiementWarning = activitePaiementWarning(
      client,
      r,
      reservations,
      resaOptions,
      resaTarifs,
      paiementsEtapes,
      paiementsPrevus
    );
    const acompteWarning = acompteWaitingWarning(client, r, reservations, resaOptions, resaTarifs);
    const busEscalation = busEscalations.find((e) => e.reservation_id === r.id);
    const assouanVerification = assouanVerifications.find((v) => v.reservation_id === r.id);
    return (
      <div
        key={r.id}
        onClick={() => onToggleExpand(r.id)}
        className="cursor-pointer rounded-md bg-[#fafafa]/50 px-2.5 py-1.5 text-sm hover:bg-[#fafafa]"
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`font-medium ${r.statut_resa === "Annulée" ? "text-red-600" : "text-[#171717]"}`}>
            {cleanActivityTitle(r.nom_activite) || "Activité sans nom"}
            {r.horaire_souhaite ? ` (${r.horaire_souhaite})` : ""}
            {r.statut_resa === "Annulée" ? ` ${fmtAnnulationSuffix(r.annulation_date, r.annulation_heure)}` : ""}
          </span>
          {r.info_importante.trim() && (
            <span
              title={r.info_importante}
              className="max-w-[220px] truncate rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-medium text-red-700"
            >
              ⚠ {r.info_importante}
            </span>
          )}
          {r.montgolfiere_annulee && (
            <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[11px] font-medium text-orange-700">
              🎈 Montgolfière annulée
            </span>
          )}
          {r.participants_retires > 0 && (
            <span
              title={r.participants_retires_motif || undefined}
              className="rounded-full bg-neutral-200 px-2 py-0.5 text-[11px] font-medium text-neutral-700"
            >
              −{r.participants_retires} participant{r.participants_retires > 1 ? "s" : ""}
            </span>
          )}
          {momentBadge(r) && (
            <span className="rounded-full bg-[#C9973E]/20 px-2 py-0.5 text-[11px] font-medium text-[#8B4531]">
              {momentBadge(r)}
            </span>
          )}
          {reductionBadge(r, client, resaOptions[r.id] || [], resaTarifs[r.id] || []) && (
            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
              {reductionBadge(r, client, resaOptions[r.id] || [], resaTarifs[r.id] || [])}
            </span>
          )}
          {enCoursBadge(r) && (
            <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-medium text-blue-700">
              {enCoursBadge(r)}
            </span>
          )}
          {activiteEnCoursAujourdhui(r) && (
            <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-medium text-blue-700">
              📍 en cours
            </span>
          )}
          {volBadge(r) && (
            <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-[11px] font-medium text-neutral-600">
              {volBadge(r)}
              {r.photo_vol_path ? " 📷" : ""}
            </span>
          )}
          {packBadge(r) && (
            <span className="rounded-full bg-[#C9973E]/15 px-2 py-0.5 text-[11px] font-medium text-[#8B4531]">
              {packBadge(r)}
            </span>
          )}
          {siteCaireBadge(r) && (
            <span className="rounded-full bg-[#0F5C56]/10 px-2 py-0.5 text-[11px] font-medium text-[#0F5C56]">
              {siteCaireBadge(r)}
            </span>
          )}
          {taxeTransfertManquante(r, hotelHorsHurghada, hotelVille) && (
            <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-700">
              ⚠ Taxe de transfert manquante
            </span>
          )}
          {r.billet_requis && (r.billet_liens || []).length === 0 && r.statut_resa !== "Annulée" && (
            <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-700">
              ✈ Billet en attente
            </span>
          )}
          {pointureBadge(r) && (
            <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-[11px] font-medium text-neutral-600">
              {pointureBadge(r)}
            </span>
          )}
          {chevalChameauBadge(r, client) && (
            <span className="rounded-full bg-[#8B4531] px-2 py-0.5 text-[11px] font-semibold text-white">
              {chevalChameauBadge(r, client)}
            </span>
          )}
          {quadBuggyBadge(r) && (
            <span className="rounded-full bg-[#8B4531] px-2 py-0.5 text-[11px] font-semibold text-white">
              {quadBuggyBadge(r)}
            </span>
          )}
          {optionsBadge((resaOptions[r.id] || []).filter((o) => !isDeuxiemeIleOption(o.nom)), reservations, r.id) && (
            <span className="rounded-full bg-[#0F5C56] px-2 py-0.5 text-[11px] font-medium text-white">
              {optionsBadge((resaOptions[r.id] || []).filter((o) => !isDeuxiemeIleOption(o.nom)), reservations, r.id)}
            </span>
          )}
          {busEscalation && (
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                busEscalation.statut === "refusee"
                  ? "bg-red-100 text-red-700"
                  : "bg-amber-100 text-amber-700"
              }`}
            >
              {busEscalation.statut === "refusee"
                ? "⚠ Bus refusé — à traiter"
                : "⏳ Bus en attente de validation"}
            </span>
          )}
          {assouanVerification && assouanVerification.statut !== "validee" && (
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                assouanVerification.statut === "refusee"
                  ? "bg-red-100 text-red-700"
                  : "bg-amber-100 text-amber-700"
              }`}
            >
              {assouanVerification.statut === "refusee"
                ? "⚠ Hébergement Assouan à refaire"
                : "⏳ Hébergement Assouan en attente de validation"}
            </span>
          )}
          {acompteWarning && (
            <span className="text-xs font-medium text-yellow-700">
              ⚠️waiting {euros(acompteWarning.montant)}€ {acompteWarning.mode}
            </span>
          )}
          {paiementWarning && (
            <span className="text-xs font-medium text-red-600">
              ⚠️ {paiementWarningLabel(paiementWarning, euros)} to pay to activity
            </span>
          )}
          {r.avoir_utilise > 0 && (
            <span className="rounded-full bg-[#C9973E]/20 px-2 py-0.5 text-[11px] font-medium text-[#8B4531]">
              Avoir de {euros(r.avoir_utilise)} € utilisé sur cette activité
            </span>
          )}
          {avoirs
            // Une transformation partielle de remboursement en avoir peut
            // en créer plusieurs sur la même activité (ex. 10€ puis encore
            // 10€ du reliquat) — .find() n'en affichait qu'un seul, faisant
            // disparaître les suivants sans trace.
            .filter((a) => a.activite_id === r.id && a.utilise_sur)
            .map((avoirGenere) => (
              <span
                key={avoirGenere.id}
                className="rounded-full bg-[#C9973E]/20 px-2 py-0.5 text-[11px] font-medium text-[#8B4531]"
              >
                Avoir généré ({euros(avoirGenere.montant)} €) — utilisé sur : {avoirGenere.utilise_sur}
              </span>
            ))}
        </div>
        <div className="mt-0.5 flex items-center gap-2 text-xs text-neutral-500">
          <span>
            {day ? fmtDate(day) : "Date à définir"}
            {day && r.date_fin && r.date_fin !== day ? ` → ${fmtDateShort(r.date_fin)}` : ""}
          </span>
          {r.pickup_reel ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                askPickup(r);
              }}
              className="hover:underline"
              title="Modifier l'heure"
            >
              · Pick-up {r.pickup_reel}{r.pickup_veille ? " (la veille)" : ""}
            </button>
          ) : (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                askPickup(r);
              }}
              title="Pick-up manquant"
              className="text-red-500 hover:text-red-600"
            >
              ⏰
            </button>
          )}
        </div>
        <div className="mt-1 text-xs text-neutral-500">{paxLine(r, client)}</div>
        <div className="mt-1.5 flex items-center justify-between">
          <span className="font-amounts text-sm font-bold text-[#171717]">{euros(total)} €</span>
          {badge &&
            (r.statut_resa === "Annulée" ? (
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${badge.className}`}>
                {badge.label}
              </span>
            ) : (
              <div onClick={(e) => e.stopPropagation()}>
                <StatutBadgeSelect
                  value={r.paiement_statut || "attente"}
                  options={STATUT_PAIEMENT_OPTIONS}
                  onChange={(v) => onUpdateReservation(r.id, { paiement_statut: v })}
                />
              </div>
            ))}
        </div>
      </div>
    );
  };

  const dateless = reservationsAffichees.filter((r) => !r.date_debut);
  // Les jours affichés viennent des dates des activités elles-mêmes, pas
  // du séjour du client — sinon une activité datée disparaît silencieusement
  // dès que le séjour (Contact > Séjour) n'est pas encore renseigné, ou que
  // l'activité tombe hors de cette plage (avant l'arrivée, après le départ).
  // Un jour par activité datée — sur sa date de début uniquement, jamais un
  // groupe par jour couvert (une activité sur plusieurs jours, ex. "Le
  // Caire 2 jours", ne doit apparaître qu'une seule fois, avec sa plage de
  // dates affichée sur cette unique carte — pas une carte par jour).
  const daySet = new Set<string>();
  reservationsAffichees.forEach((r) => {
    if (!r.date_debut) return;
    daySet.add(r.date_debut);
  });
  const days = Array.from(daySet).sort();

  if (dateless.length === 0 && days.length === 0 && nbAnnulees === 0) {
    return <div className="text-sm text-neutral-400">Aucune activité planifiée pour l&apos;instant.</div>;
  }

  const expandedReservation = reservationsAffichees.find((r) => r.id === expandedId) || null;

  const expOptions = expandedReservation ? resaOptions[expandedReservation.id] || [] : [];
  const expTarifs = expandedReservation ? resaTarifs[expandedReservation.id] || [] : [];
  const expTotal = expandedReservation
    ? resaTotalMontant(expandedReservation, client, expOptions, expTarifs)
    : 0;
  const expBadge = expandedReservation
    ? expandedReservation.statut_resa === "Annulée"
      ? badgeAnnulation(expandedReservation, remboursements)
      : paiementBadge(client, expandedReservation, reservations, resaOptions, resaTarifs, paiementsEtapes)
    : null;
  const expBreakdown = expandedReservation
    ? resaBreakdown(expandedReservation, client, expOptions, expTarifs, reservations, hotelVille)
    : [];
  const egyptBlock = expandedReservation
    ? buildEgyptActivityBlock(
        client,
        expandedReservation,
        expOptions,
        reservations,
        resaOptions,
        resaTarifs,
        paiementsEtapes,
        clientHotels,
        hotelVille,
        paiementsPrevus
      )
    : "";
  const egyptBlockAffiche = egyptBlockEdite ?? egyptBlock;
  const egyptPaiementWarning = expandedReservation
    ? activitePaiementWarning(
        client,
        expandedReservation,
        reservations,
        resaOptions,
        resaTarifs,
        paiementsEtapes,
        paiementsPrevus
      )
    : null;
  const copyEgyptBlock = async () => {
    try {
      await navigator.clipboard.writeText(egyptBlockAffiche);
      setCopiedEgypt(true);
      setTimeout(() => setCopiedEgypt(false), 1500);
      // Trace ce qui vient d'être communiqué (montant à payer, pas le prix
      // de cette seule activité) — voir MontantCommuniqueAlertModal. Only
      // si le bloc copié contenait réellement une ligne "Payment" (sinon
      // rien n'a été communiqué sur le montant à payer).
      if (egyptPaiementWarning && egyptPaiementWarning.devise === "€" && expandedReservation) {
        const supabase = createClient();
        const parNom = await getCurrentUserNom(supabase);
        onUpdateClient({
          montant_communique_montant: egyptPaiementWarning.amount,
          montant_communique_le: new Date().toISOString(),
          montant_communique_par_nom: parNom,
          montant_communique_activite_id: expandedReservation.id,
          montant_communique_activite_nom: cleanActivityTitle(expandedReservation.nom_activite) || "",
        });
      }
    } catch {
      // clipboard indisponible, ignorer
    }
  };

  return (
    <div className="space-y-4">
      {expandedReservation && !editingExpanded && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => onToggleExpand(null)}
        >
          <div
            className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-lg border border-neutral-200 bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <h3
                className={`font-heading flex flex-wrap items-center gap-1.5 text-lg font-semibold ${
                  expandedReservation.statut_resa === "Annulée" ? "text-red-600" : "text-[#171717]"
                }`}
              >
                {cleanActivityTitle(expandedReservation.nom_activite) || "Activité sans nom"}
                {expandedReservation.horaire_souhaite ? ` (${expandedReservation.horaire_souhaite})` : ""}
                {expandedReservation.statut_resa === "Annulée"
                  ? ` ${fmtAnnulationSuffix(expandedReservation.annulation_date, expandedReservation.annulation_heure)}`
                  : ""}
                {expandedReservation.info_importante.trim() && (
                  <span
                    title={expandedReservation.info_importante}
                    className="max-w-[220px] truncate rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-700"
                  >
                    ⚠ {expandedReservation.info_importante}
                  </span>
                )}
                {expandedReservation.montgolfiere_annulee && (
                  <span className="rounded-full bg-orange-100 px-2 py-0.5 text-xs font-medium text-orange-700">
                    🎈 Montgolfière annulée
                  </span>
                )}
                {expandedReservation.participants_retires > 0 && (
                  <span
                    title={expandedReservation.participants_retires_motif || undefined}
                    className="rounded-full bg-neutral-200 px-2 py-0.5 text-xs font-medium text-neutral-700"
                  >
                    −{expandedReservation.participants_retires} participant
                    {expandedReservation.participants_retires > 1 ? "s" : ""}
                  </span>
                )}
                {reductionBadge(expandedReservation, client, expOptions, expTarifs) && (
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-700">
                    {reductionBadge(expandedReservation, client, expOptions, expTarifs)}
                  </span>
                )}
                {optionsBadge(expOptions.filter((o) => !isDeuxiemeIleOption(o.nom)), reservations, expandedReservation.id) && (
                  <span className="rounded-full bg-[#0F5C56] px-2 py-0.5 text-xs font-medium text-white">
                    {optionsBadge(expOptions.filter((o) => !isDeuxiemeIleOption(o.nom)), reservations, expandedReservation.id)}
                  </span>
                )}
              </h3>
              <div className="flex shrink-0 items-center gap-1.5">
                {expandedReservation.statut_resa === "Annulée" &&
                  (expandedReservation.annulation_remb_avoir ? (
                    // Un remboursement/avoir a déjà été créé pour cette
                    // annulation — rouvrir la modale créerait un doublon
                    // (déjà arrivé : deux avoirs pour la même activité,
                    // comptés en double dans le total à traiter).
                    <span
                      title={`Déjà traité : ${
                        expandedReservation.annulation_remb_avoir === "rembourse" ? "remboursement" : "avoir"
                      } créé pour cette annulation — à retirer dans Suivi avant d'en recréer un.`}
                      className="flex h-7 w-7 items-center justify-center rounded-full bg-neutral-100 text-neutral-400"
                    >
                      💶
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setRembAvoirActiviteId(expandedReservation.id)}
                      title="Ajouter un remboursement ou un avoir pour cette activité"
                      className="flex h-7 w-7 items-center justify-center rounded-full bg-[#C9973E]/10 text-[#8B4531] hover:bg-[#C9973E]/20"
                    >
                      💶
                    </button>
                  ))}
                {expandedReservation.statut_resa === "Annulée" ? (
                  <button
                    type="button"
                    onClick={async () => {
                      const aTraiter = expandedReservation.annulation_remb_avoir;
                      const ok = await confirm({
                        title: "Reprogrammer cette activité ?",
                        message: aTraiter
                          ? `L'activité redevient active (statut Confirmée) et l'annulation est effacée. Un ${
                              aTraiter === "avoir" ? "avoir" : "remboursement"
                            } a été créé pour cette annulation — la prochaine étape te proposera de le supprimer.`
                          : "L'activité redevient active (statut Confirmée) et l'annulation est effacée.",
                        confirmLabel: "Reprogrammer",
                      });
                      if (!ok) return;

                      // Un remboursement/avoir déjà créé pour cette annulation
                      // n'est pas retiré automatiquement (risque de double
                      // avantage si le client est remboursé/crédité ET que
                      // l'activité redevient active) — on demande explicitement
                      // avant de le supprimer, plutôt que de le faire taire ou
                      // de laisser l'équipe l'oublier. On vérifie TOUJOURS les
                      // deux tables (pas seulement celle indiquée par
                      // annulation_remb_avoir) : une transformation partielle
                      // de remboursement en avoir (SuiviStep) laisse le flag
                      // sur "rembourse" alors qu'un avoir existe désormais
                      // aussi pour cette même activité.
                      const supabase = createClient();
                      const [{ data: avoirsLies, error: errAvoirs }, { data: rembsLies, error: errRembs }] =
                        await Promise.all([
                          supabase
                            .from("avoirs")
                            .select("id, montant, montant_restant")
                            .eq("activite_id", expandedReservation.id),
                          supabase
                            .from("remboursements")
                            .select("id, montant, statut")
                            .eq("activite_id", expandedReservation.id),
                        ]);
                      if (errAvoirs || errRembs) {
                        toast("Impossible de vérifier les remboursements/avoirs liés — reprogrammation annulée par précaution.");
                        return;
                      }

                      if (avoirsLies && avoirsLies.length > 0) {
                        const dejaConsomme = avoirsLies.reduce(
                          (s, l) => s + (Number(l.montant) || 0) - (Number(l.montant_restant) || 0),
                          0
                        );
                        const supprimer = await confirm({
                          title: "Supprimer le ou les avoirs liés ?",
                          message:
                            dejaConsomme > 0
                              ? `Cette activité redevient active. ${dejaConsomme} € d'avoir(s) lié(s) ont déjà été utilisés sur d'autres activités — les supprimer laissera ce montant compté comme payé sans trace d'origine. Les supprimer quand même ?`
                              : "Cette activité redevient active. Faut-il aussi supprimer le ou les avoirs créés pour son annulation, pour éviter un double avantage au client ?",
                          confirmLabel: "Supprimer",
                          cancelLabel: "Garder tel quel",
                          danger: true,
                        });
                        if (supprimer) {
                          await supabase
                            .from("avoirs")
                            .delete()
                            .in("id", avoirsLies.map((l) => l.id));
                        }
                      }

                      if (rembsLies && rembsLies.length > 0) {
                        const supprimer = await confirm({
                          title: "Supprimer le ou les remboursements liés ?",
                          message:
                            "Cette activité redevient active. Faut-il aussi supprimer le ou les remboursements créés pour son annulation, pour éviter un double avantage au client ?",
                          confirmLabel: "Supprimer",
                          cancelLabel: "Garder tel quel",
                          danger: true,
                        });
                        if (supprimer) {
                          await supabase
                            .from("remboursements")
                            .delete()
                            .in("id", rembsLies.map((l) => l.id));
                        }
                      }

                      onUpdateReservation(expandedReservation.id, {
                        statut_resa: "Confirmée",
                        annulation_raison: "",
                        annulation_date: null,
                        annulation_remb_avoir: "",
                        annulation_exception_hossam: false,
                        annulation_prevenir_hossam: false,
                        annulation_type: "client",
                        annulation_delai_raison: "",
                      });
                    }}
                    title="Reprogrammer cette activité (annule l'annulation)"
                    className="flex h-7 w-7 items-center justify-center rounded-full bg-[#0F5C56]/10 text-[#0F5C56] hover:bg-[#0F5C56]/20"
                  >
                    ↩
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setAnnulerActiviteId(expandedReservation.id)}
                    title="Annuler l'activité (raison, remboursement/avoir)"
                    className="flex h-7 w-7 items-center justify-center rounded-full bg-red-50 text-red-600 hover:bg-red-100"
                  >
                    🚫
                  </button>
                )}
                {isMontgolfiereActivity(expandedReservation.nom_activite) &&
                  !expandedReservation.montgolfiere_annulee &&
                  expandedReservation.statut_resa !== "Annulée" && (
                    <button
                      type="button"
                      onClick={() => setMontgolfiereActiviteId(expandedReservation.id)}
                      title="Montgolfière annulée par le gouvernement (le reste de l'activité n'est pas annulé)"
                      className="flex h-7 w-7 items-center justify-center rounded-full bg-orange-50 text-orange-600 hover:bg-orange-100"
                    >
                      🎈
                    </button>
                  )}
                {expandedReservation.statut_resa !== "Annulée" && (
                  <button
                    type="button"
                    onClick={() => setRetirerParticipantsActiviteId(expandedReservation.id)}
                    title="Retirer une partie des participants (le reste garde l'activité)"
                    className="flex h-7 w-7 items-center justify-center rounded-full bg-neutral-100 text-neutral-600 hover:bg-neutral-200"
                  >
                    👤−
                  </button>
                )}
                {expandedReservation.statut_resa === "Brouillon" && (
                  // Jusqu'ici la seule façon de faire passer une activité de
                  // Brouillon à Confirmée était de confirmer le CLIENT entier
                  // (bascule tout son lot d'activités d'un coup) — aucune
                  // action ne permettait de valider une seule activité
                  // précise (Mélanie, 2026-09-20).
                  <button
                    type="button"
                    onClick={() => onUpdateReservation(expandedReservation.id, { statut_resa: "Confirmée" })}
                    title="Valider cette activité (passe de Brouillon à Confirmée)"
                    className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 hover:bg-emerald-100"
                  >
                    ✓
                  </button>
                )}
                <button
                  type="button"
                  onClick={async () => {
                    // Pas de window.confirm ici : deleteReservation gère déjà
                    // sa propre confirmation (et, si un règlement est
                    // rattaché à cette activité, ouvre un pop-up de
                    // résolution à la place — un confirm() natif en plus
                    // bloquait ce second pop-up sans rien y ajouter).
                    await onDeleteReservation(expandedReservation.id);
                    onToggleExpand(null);
                  }}
                  title="Supprimer définitivement cette activité"
                  className="flex h-7 w-7 items-center justify-center rounded-full bg-neutral-100 text-neutral-500 hover:bg-red-50 hover:text-red-600"
                >
                  🗑
                </button>
                <button
                  type="button"
                  onClick={() => onToggleExpand(null)}
                  className="flex h-7 w-7 items-center justify-center rounded-full text-neutral-400 hover:bg-neutral-100 hover:text-[#171717]"
                >
                  ✕
                </button>
              </div>
            </div>
            <div className="mt-3">
              <button
                type="button"
                onClick={() => setEditingExpanded(true)}
                className="block w-full text-left"
              >
                <DetailRow label="Client">{client.nom || "Sans nom"}</DetailRow>
              </button>
              {expandedReservation.date_debut && (
                <DetailRow label="Date">
                  <span className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingExpanded(true)}
                      className="hover:underline"
                    >
                      {fmtDateShort(expandedReservation.date_debut)}
                      {expandedReservation.date_fin &&
                      expandedReservation.date_fin !== expandedReservation.date_debut
                        ? ` → ${fmtDateShort(expandedReservation.date_fin)}`
                        : ""}
                    </button>
                    {expandedReservation.pickup_reel ? (
                      <button
                        type="button"
                        onClick={() => askPickup(expandedReservation)}
                        className="text-[#0F5C56] hover:underline"
                        title="Modifier l'heure"
                      >
                        🚐 {expandedReservation.pickup_reel}
                        {expandedReservation.pickup_veille ? " (la veille)" : ""}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => askPickup(expandedReservation)}
                        className="text-xs font-normal text-red-500 hover:text-red-600"
                      >
                        + Pick-up
                      </button>
                    )}
                  </span>
                </DetailRow>
              )}
              {expandedReservation.pickup_modifie_le && (
                <p className="-mt-1 pb-1 text-right text-[11px] text-neutral-400">
                  modifié : {expandedReservation.pickup_reel_precedent} → {expandedReservation.pickup_reel}
                </p>
              )}
              <button
                type="button"
                onClick={() => setEditingExpanded(true)}
                className="block w-full text-left"
              >
                <DetailRow label="PAX">{paxLine(expandedReservation, client)}</DetailRow>
              </button>
              {expBadge && (
                <DetailRow label="Paiement">
                  {expandedReservation.statut_resa === "Annulée" ? (
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${expBadge.className}`}>
                      {expBadge.label}
                    </span>
                  ) : (
                    // Badge indépendant par activité (r.paiement_statut) — ne
                    // touche jamais le solde partagé ni une reprise en attente
                    // sur une autre activité (incident Carine LELOIR du 14/09,
                    // rétabli en menu par activité sur demande de Mélanie du
                    // 16/09, mais réellement indépendant cette fois).
                    <StatutBadgeSelect
                      value={expandedReservation.paiement_statut || "attente"}
                      options={STATUT_PAIEMENT_OPTIONS}
                      onChange={(v) =>
                        onUpdateReservation(expandedReservation.id, { paiement_statut: v })
                      }
                    />
                  )}
                </DetailRow>
              )}
              <button
                type="button"
                onClick={() => setEditingExpanded(true)}
                className="block w-full text-left"
              >
                <DetailRow label="Total">{euros(expTotal)} €</DetailRow>
              </button>
              {canSeeMargins && (
                <DetailRow label="Coût réel">
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      step="0.01"
                      value={coutsMap[expandedReservation.id]?.value ?? ""}
                      onChange={(e) =>
                        // Toute frappe directe dans ce champ vaut confirmation
                        // humaine — même une estimation pré-remplie passe en
                        // "manuel" dès qu'elle est retouchée à la main.
                        onUpdateCoutReel(expandedReservation.id, Number(e.target.value) || 0, "manuel")
                      }
                      placeholder="—"
                      className="input w-24 text-sm"
                    />
                    <span>€</span>
                    {coutsMap[expandedReservation.id]?.source === "estime" && (
                      <span
                        title="Jamais vérifié à la main — pré-rempli automatiquement depuis les tarifs prestataires."
                        className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-700"
                      >
                        estimé
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={coutSuggestionLoading}
                      onClick={async () => {
                        setCoutSuggestionLoading(true);
                        setCoutSuggestionAvertissements([]);
                        try {
                          const res = await fetch(
                            `/api/direction/cout-estime?reservation_id=${expandedReservation.id}`
                          );
                          const data = await res.json();
                          if (data.estimation) {
                            onUpdateCoutReel(expandedReservation.id, data.estimation.montantEur, "estime");
                            setCoutSuggestionAvertissements(data.estimation.avertissements || []);
                          } else {
                            setCoutSuggestionAvertissements(["Aucune règle de coût connue pour cette activité."]);
                          }
                        } catch {
                          setCoutSuggestionAvertissements(["Échec du calcul — réessaie dans un instant."]);
                        } finally {
                          setCoutSuggestionLoading(false);
                        }
                      }}
                      className="whitespace-nowrap rounded-md border border-[#eaeaea] px-2 py-1 text-xs text-[#666666] hover:border-[#171717] hover:text-[#171717] disabled:opacity-50"
                    >
                      {coutSuggestionLoading ? "Calcul…" : "Suggérer"}
                    </button>
                  </div>
                  {coutSuggestionAvertissements.map((a, i) => (
                    <p key={i} className="mt-1 text-[11px] text-amber-600">
                      ⚠ {a}
                    </p>
                  ))}
                </DetailRow>
              )}
              {(isLeCaireEnAvion(expandedReservation.nom_activite) ||
                needsBilletInterneGenerique(expandedReservation.nom_activite) ||
                expandedReservation.billet_requis) && (
                <DetailRow label="Billet d'avion">
                  {/* Voir/joindre le billet directement depuis l'activité —
                      avant, seul Suivis > Billets d'avion le permettait, et
                      une activité jamais passée par le popup Hossam (import
                      Notion, popup zappé...) n'y apparaissait même pas,
                      donc impossible d'y joindre quoi que ce soit (vécu sur
                      Manon DALLA COSTA). billetUploadPatch se charge de
                      passer billet_requis à true si besoin dès qu'un
                      fichier est réellement déposé. */}
                  <BilletAvionUpload
                    paths={expandedReservation.billet_liens || []}
                    onChange={(paths) =>
                      onUpdateReservation(expandedReservation.id, billetUploadPatch(expandedReservation, paths))
                    }
                    hideLabel
                  />
                </DetailRow>
              )}
            </div>
            {expBreakdown.length > 0 && (
              <div className="mt-1 space-y-1 border-t border-neutral-100 pt-2 text-xs text-neutral-500">
                {expBreakdown.map((line, i) => (
                  <div key={i} className="flex items-center justify-between gap-2">
                    <span>{line.label}</span>
                    <span>= {euros(line.amount)} €</span>
                  </div>
                ))}
              </div>
            )}
            <p className="mt-3 text-center text-xs text-neutral-400">
              Clique sur une ligne pour modifier cette activité
            </p>

            {expandedReservation.programme_personnalise.trim() && (
              <div className="mt-3 rounded-md border border-neutral-200 bg-[#fafafa] p-3">
                <p className="mb-1 text-xs font-medium text-neutral-500">Programme</p>
                <p className="whitespace-pre-wrap text-sm text-[#171717]">
                  {expandedReservation.programme_personnalise}
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={() => setEgyptOpen((o) => !o)}
              className="mt-2 flex items-center gap-1 text-xs text-neutral-400 hover:text-neutral-600"
            >
              <span className={`transition-transform ${egyptOpen ? "rotate-90" : ""}`}>›</span>
              Bloc équipe Égypte
            </button>
            {egyptOpen && (
              <div className="mt-1 rounded-md border border-[#666666]/20 bg-white p-3">
                {/* Hauteur plafonnée avec défilement interne — sinon la
                    boîte grossit indéfiniment avec le nombre de lignes
                    (mobile ET desktop, Mélanie 2026-09-19). Affiché en texte
                    simple par défaut (pas un <textarea>) : sur Safari, le
                    texte d'un <textarea> ignore parfois la taille de police
                    CSS demandée — confirmé par capture d'écran réelle sur
                    iPhone. Le <textarea> ne sert plus qu'en mode édition. */}
                {egyptEditing ? (
                  <textarea
                    autoFocus
                    value={egyptBlockAffiche}
                    onChange={(e) => {
                      setEgyptBlockEdite(e.target.value);
                      onUpdateReservation(expandedReservation.id, { egypt_block_note: e.target.value });
                    }}
                    onBlur={() => setEgyptEditing(false)}
                    rows={8}
                    className="max-h-40 w-full resize-y overflow-y-auto whitespace-pre-wrap rounded-md bg-[#fafafa] p-2 text-sm"
                  />
                ) : (
                  <div
                    onClick={() => setEgyptEditing(true)}
                    title="Cliquer pour modifier"
                    className="max-h-40 w-full cursor-text overflow-y-auto whitespace-pre-wrap rounded-md bg-[#fafafa] p-2 text-sm"
                  >
                    {egyptBlockAffiche}
                  </div>
                )}
                <div className="mt-2 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={copyEgyptBlock}
                    className="rounded-md bg-[#C9973E] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90"
                  >
                    {copiedEgypt ? "Copié ✓" : "Copier"}
                  </button>
                  {egyptBlockEdite !== undefined && egyptBlockEdite !== egyptBlock && (
                    <button
                      type="button"
                      onClick={() => {
                        setEgyptBlockEdite(undefined);
                        onUpdateReservation(expandedReservation.id, { egypt_block_note: "" });
                      }}
                      className="text-xs text-neutral-400 hover:underline"
                    >
                      Revenir au texte pré-rempli
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {expandedReservation && editingExpanded && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => onToggleExpand(null)}
        >
          <div
            className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-lg shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <AddActivityWizard
              key={expandedReservation.id}
              editReservationId={expandedReservation.id}
              client={client}
              catalogue={catalogue}
              catalogueTarifs={catalogueTarifs}
              transfertTarifs={transfertTarifs}
              catalogueOptions={catalogueOptions}
              hotelHorsHurghada={hotelHorsHurghada}
              onAddReservation={async () => null}
              onUpdateReservation={onUpdateReservation}
              onDeleteReservation={onDeleteReservation}
              onAddOption={onAddOption}
              onUpdateOption={onUpdateOption}
              onDeleteOption={onDeleteOption}
              onAddTarif={onAddTarif}
              onUpdateTarif={onUpdateTarif}
              onDeleteTarif={onDeleteTarif}
              reservations={reservations}
              resaOptions={resaOptions}
              resaTarifs={resaTarifs}
              onFinish={() => onToggleExpand(null)}
              onCancel={() => onToggleExpand(null)}
              onBusEscalation={onBusEscalation}
              onJourEscalation={onJourEscalation}
              onAssouanVerification={onAssouanVerification}
            />
          </div>
        </div>
      )}
      {nbAnnulees > 0 && (
        <button
          onClick={() => setVoirAnnulees((v) => !v)}
          className="text-xs font-medium text-neutral-500 hover:text-[#171717] hover:underline"
        >
          {voirAnnulees
            ? "Masquer les activités annulées"
            : `Voir les activités annulées (${nbAnnulees})`}
        </button>
      )}
      {dateless.length > 0 && (
        <div className="rounded-md border border-[#666666]/15 bg-white p-2.5">
          <div className="mb-1.5">
            <span className="font-heading text-sm font-semibold text-[#171717]">
              Activités sans date
            </span>
          </div>
          <div className="space-y-1.5">{dateless.map((r) => renderCard(r))}</div>
        </div>
      )}

      {days.map((day) => {
        const dayResas = reservationsAffichees.filter((r) => r.date_debut === day);

        return (
          <div key={day} className="rounded-md border border-[#666666]/15 bg-white p-2.5">
            <div className="space-y-1.5">{dayResas.map((r) => renderCard(r, day))}</div>
          </div>
        );
      })}

      {annulerActiviteId &&
        (() => {
          const resaAnnuler = reservations.find((r) => r.id === annulerActiviteId);
          if (!resaAnnuler) return null;
          return (
            <AnnulerActiviteModal
              r={resaAnnuler}
              client={client}
              reservations={reservations}
              resaOptions={resaOptions}
              resaTarifs={resaTarifs}
              paiementsEtapes={paiementsEtapes}
              options={resaOptions[resaAnnuler.id] || []}
              tarifs={resaTarifs[resaAnnuler.id] || []}
              catalogueItem={catalogue.find((c) => c.id === resaAnnuler.catalogue_item_id)}
              onUpdate={(patch) => onUpdateReservation(resaAnnuler.id, patch)}
              onUpdateClient={onUpdateClient}
              onAddPaiementEtape={onAddPaiementEtape}
              onClose={() => setAnnulerActiviteId(null)}
            />
          );
        })()}

      {montgolfiereActiviteId &&
        (() => {
          const resaMontgolfiere = reservations.find((r) => r.id === montgolfiereActiviteId);
          if (!resaMontgolfiere) return null;
          return (
            <AnnulerMontgolfiereModal
              r={resaMontgolfiere}
              client={client}
              onUpdate={(patch) => onUpdateReservation(resaMontgolfiere.id, patch)}
              onClose={() => setMontgolfiereActiviteId(null)}
            />
          );
        })()}

      {retirerParticipantsActiviteId &&
        (() => {
          const resaCible = reservations.find((r) => r.id === retirerParticipantsActiviteId);
          if (!resaCible) return null;
          return (
            <RetirerParticipantsModal
              r={resaCible}
              client={client}
              options={resaOptions[resaCible.id] || []}
              tarifs={resaTarifs[resaCible.id] || []}
              coutReel={canSeeMargins ? coutsMap[resaCible.id]?.value : undefined}
              onUpdateCoutReel={
                canSeeMargins
                  ? // Ajustement proportionnel automatique (retrait de
                    // participants) — jamais une vraie nouvelle estimation ni
                    // une saisie humaine : garde la source déjà en place.
                    (value) => onUpdateCoutReel(resaCible.id, value, coutsMap[resaCible.id]?.source ?? "manuel")
                  : undefined
              }
              onUpdate={(patch) => onUpdateReservation(resaCible.id, patch)}
              onUpdateOption={(optId, patch) => onUpdateOption(resaCible.id, optId, patch)}
              onUpdateClient={onUpdateClient}
              onClose={() => setRetirerParticipantsActiviteId(null)}
            />
          );
        })()}

      {rembAvoirActiviteId &&
        (() => {
          const resaCible = reservations.find((r) => r.id === rembAvoirActiviteId);
          if (!resaCible) return null;
          const montantSuggere = resaTotalMontant(
            resaCible,
            client,
            resaOptions[resaCible.id] || [],
            resaTarifs[resaCible.id] || []
          );
          return (
            <AjouterRemboursementAvoirModal
              client={client}
              r={resaCible}
              montantSuggere={montantSuggere}
              onUpdateClient={onUpdateClient}
              onUpdateReservation={(patch) => onUpdateReservation(resaCible.id, patch)}
              onClose={() => setRembAvoirActiviteId(null)}
            />
          );
        })()}
    </div>
  );
}
