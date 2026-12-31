"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { BADGE_TERMINAL_CB, estPaiementCb, libelleModeRdvCourt } from "@/lib/paiementRdv";
import { hotelDuRdv } from "@/lib/hotelHelp";
import {
  CatalogueItem,
  Client,
  ClientHotel,
  PaiementEtape,
  PaiementPrevu,
  PlanningShift,
  Profile,
  Reservation,
  ReservationOption,
  ReservationTarif,
  UserShift,
} from "@/lib/types";
import {
  activiteEnAttenteRaisons,
  billetRequisEffectif,
  cleanActivityTitle,
  firstActivityDateMap,
  joursSansReponseProspect,
  paxSummary,
  prospectRelanceUrgente,
  resaTotalMontant,
  trierProspectsReserve,
  reservationsActives,
  reservationsPourCA,
  SharedActivityAlert,
  urgenceProspect,
} from "@/lib/resa";
import { idsProspectsDoublons } from "@/lib/doublonsKommo";
import { clientEstAirbnb, infosManquantesToutes } from "@/lib/infosManquantes";
import { addDays, localDateStr } from "@/lib/dates";
import { STATUTS, STATUT_COLORS } from "@/lib/constants";
import AlerteIntegrationSante from "@/components/AlerteIntegrationSante";
import DonutChart from "@/components/charts/DonutChart";
import ProspectSummaryModal from "@/components/ProspectSummaryModal";
import AppelInfoModal from "@/components/AppelInfoModal";
import QuickAddClient from "@/components/QuickAddClient";
import PickClientModal from "@/components/PickClientModal";
import PaiementsDuJourModal, { computePaiementsDuJour } from "@/components/PaiementsDuJourModal";
import { RdvPaiementModal } from "@/components/suivis/SuivisRows";
import { daysSince, euros, firstNameFromEmail, fmtDate } from "@/lib/dashboardFormat";
import {
  ActionRow,
  Avatar,
  InfoListModal,
  Metric,
} from "@/components/dashboard/DashboardPrimitives";
import TeamNotes from "@/components/dashboard/TeamNotes";

export default function DashboardView({
  userEmail,
  viewAsUserId,
  clients,
  reservations,
  resaOptions,
  resaTarifs,
  isDirection,
  onOpenClient,
  onOpenClientForNewActivity,
  onOpenClientForCancelActivity,
  onOpenClientForRemboursement,
  onOpenClientForPaiements,
  onOpenRemboursements,
  onOpenRdvPaiements,
  onOpenPickupsChambres,
  onOpenNumerosChambre,
  onOpenAuRevoir,
  onOpenAvisClients,
  onOpenBilletsAvion,
  onOpenPaypalPaiements,
  paypalPaiementsNonRattaches,
  onCreateClient,
  onUpdateClient,
  onUpdateReservation,
  onMarquerRepriseReglee,
  onReporterReste,
  onDeleteClient,
  catalogue,
  showTeamShiftsToday,
  teamPlanningShifts,
  teamProfiles,
  displayFirstName,
  paiementsEtapes,
  paiementsPrevus,
  onMarquerPaiementPrevuRegle,
  clientHotels,
  sharedAlerts,
  onRevoirPlacesRestantes,
}: {
  userEmail: string;
  // Simulation "Aperçu vu par" (AppShell) : affiche le shift du jour de
  // CETTE personne plutôt que celui du vrai compte connecté.
  viewAsUserId?: string;
  clients: Client[];
  reservations: Reservation[];
  resaOptions: Record<string, ReservationOption[]>;
  resaTarifs: Record<string, ReservationTarif[]>;
  isDirection: boolean;
  onOpenClient: (id: string) => void;
  onOpenClientForNewActivity: (id: string) => void;
  onOpenClientForCancelActivity: (id: string) => void;
  onOpenClientForRemboursement: (id: string) => void;
  onOpenClientForPaiements: (id: string) => void;
  onOpenRemboursements: () => void;
  onOpenRdvPaiements: () => void;
  onOpenPickupsChambres: () => void;
  onOpenNumerosChambre: () => void;
  onOpenAuRevoir: () => void;
  onOpenAvisClients: () => void;
  onOpenBilletsAvion: () => void;
  onOpenPaypalPaiements: () => void;
  paypalPaiementsNonRattaches: number;
  onCreateClient: (fields: {
    nom: string;
    telephone: string;
    canal: string;
    statut: "Prospect" | "Client confirmé";
  }) => Promise<Client | null>;
  onUpdateClient: (id: string, patch: Partial<Client>) => void;
  onUpdateReservation: (id: string, patch: Partial<Reservation>) => void;
  onMarquerRepriseReglee: (clientId: string, date: string) => void;
  onReporterReste: (
    clientId: string,
    p: { montant: number; montantEgp: number; mode: string; date: string; activiteId: string; activiteNom: string; prochaineActiviteId: string }
  ) => void;
  onDeleteClient: (id: string) => Promise<boolean>;
  catalogue: CatalogueItem[];
  // Équipe Égypte (Hossam, Bodé) : pas d'accès à Planning équipe, donc pas
  // d'autre moyen de savoir qui contacter aujourd'hui — ce petit récap
  // compense en listant les shifts du jour directement sur le tableau de
  // bord. true seulement quand "rh" est dans leur nav_masque (AppShell).
  showTeamShiftsToday: boolean;
  teamPlanningShifts: PlanningShift[];
  teamProfiles: Profile[];
  // Prénom réel (profil), envoyé par AppShell — évite de dépendre de
  // firstNameFromEmail(userEmail), qui donnait par ex. "Neno" pour
  // neno_hossam@yahoo.com au lieu de "Hossam". Optionnel pour ne rien
  // casser si jamais non fourni : on retombe alors sur l'ancien calcul.
  displayFirstName?: string;
  paiementsEtapes: PaiementEtape[];
  // Paiements à venir en nombre libre (voir PaiementPrevu, migration 0155) —
  // nécessaires pour que "Paiements du jour" voie aussi les montants notés à
  // la main dans la fiche client, pas seulement le solde et la reprise.
  paiementsPrevus: PaiementPrevu[];
  onMarquerPaiementPrevuRegle: (prevuId: string, date: string) => void;
  // Circuits multi-hôtels groupés par client (AppShell) — sans ça,
  // infosManquantesToutes signalait "Hôtel manquant" à tort pour tout
  // client ayant un circuit renseigné (seule la fiche individuelle avait
  // cette info jusqu'ici, voir client_hotels/ClientHotel).
  clientHotels?: Record<string, ClientHotel[]>;
  // Déjà calculées par AppShell (popup "sorties partagées" affiché
  // périodiquement) — demande de Mélanie, 2026-11-11 : pouvoir revoir ces
  // places restantes à tout moment depuis le tableau de bord, pas
  // seulement au moment où le popup s'affiche tout seul.
  sharedAlerts: SharedActivityAlert[];
  onRevoirPlacesRestantes: () => void;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [shift, setShift] = useState<UserShift | null>(null);
  const [plannedShift, setPlannedShift] = useState<PlanningShift | null>(null);
  const [editingShift, setEditingShift] = useState(false);
  const [pickClientForActivityOpen, setPickClientForActivityOpen] = useState(false);
  const [pickClientForCancelOpen, setPickClientForCancelOpen] = useState(false);
  const [pickClientForRemboursementOpen, setPickClientForRemboursementOpen] = useState(false);
  const [clientsEgyptModalOpen, setClientsEgyptModalOpen] = useState(false);
  const [expandedEgyptClientId, setExpandedEgyptClientId] = useState<string | null>(null);
  const [urgentModalOpen, setUrgentModalOpen] = useState(false);
  const [prospectsModalOpen, setProspectsModalOpen] = useState(false);
  // Nombre de prospects du "deuxième rideau" actuellement dépliés — 0 tant
  // que personne n'a cliqué, pour que l'écran soit strictement identique à
  // avant par défaut.
  const [reserveVisible, setReserveVisible] = useState(0);
  const [prospectSummaryId, setProspectSummaryId] = useState<string | null>(null);
  const [appelPopupClientId, setAppelPopupClientId] = useState<string | null>(null);
  const [rdvPopupClientId, setRdvPopupClientId] = useState<string | null>(null);
  const [rdvListModalOpen, setRdvListModalOpen] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [incompleteModalOpen, setIncompleteModalOpen] = useState(false);
  const [pickupsModalOpen, setPickupsModalOpen] = useState(false);
  const [shiftDebut, setShiftDebut] = useState("");
  const [shiftFin, setShiftFin] = useState("");
  const [showPaiementsDuJourModal, setShowPaiementsDuJourModal] = useState(false);

  useEffect(() => {
    (async () => {
      setPlannedShift(null);
      setShift(null);
      setShiftDebut("");
      setShiftFin("");
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;
      // En "Aperçu vu par" (Justine/Laura/Sylvie...), on montre l'horaire de
      // CETTE personne, pas celui du vrai compte connecté — sinon le shift
      // du jour ne s'affiche jamais pour personne d'autre que soi-même.
      const targetId = viewAsUserId ?? user.id;
      const now = new Date();
      const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
      const [{ data: planned }, { data }] = await Promise.all([
        supabase
          .from("planning_shifts")
          .select("*")
          .eq("user_id", targetId)
          .eq("date", todayStr)
          .maybeSingle(),
        supabase.from("user_shifts").select("*").eq("user_id", targetId).maybeSingle(),
      ]);
      if (planned) setPlannedShift(planned as PlanningShift);
      if (data) {
        setShift(data as UserShift);
        setShiftDebut((data as UserShift).shift_debut);
        setShiftFin((data as UserShift).shift_fin);
      }
    })();
  }, [supabase, viewAsUserId]);

  const saveShift = async () => {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;
    // Même cible que la lecture plus haut (viewAsUserId ?? user.id) — sans
    // ça, éditer le shift en "Aperçu vu par" quelqu'un d'autre écrasait
    // silencieusement le shift du compte réellement connecté au lieu de
    // celui affiché à l'écran.
    const targetId = viewAsUserId ?? user.id;
    await supabase
      .from("user_shifts")
      .upsert({ user_id: targetId, shift_debut: shiftDebut, shift_fin: shiftFin });
    setShift({ user_id: targetId, shift_debut: shiftDebut, shift_fin: shiftFin, updated_at: "" });
    setEditingShift(false);
  };

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayStr = localDateStr(today);
  const tomorrowStr = addDays(todayStr, 1);
  const in14Days = addDays(todayStr, 14);

  const clientById = (id: string) => clients.find((c) => c.id === id);

  const clientsInEgypt = clients.filter(
    (c) => c.date_debut && c.date_fin && c.date_debut <= todayStr && todayStr <= c.date_fin
  );

  // Même définition qu'un vrai RDV paiement (Suivis > RDV paiements,
  // SuivisView.tsx) : sans (solde_rdv_heure || solde_rdv_lieu), un solde
  // simplement daté à aujourd'hui mais réglé à distance (PayPal/virement,
  // sans rendez-vous prévu) se comptait ici comme "RDV paiement" urgent
  // alors qu'aucun rendez-vous n'existe réellement.
  const rdvToday = clients.filter(
    (c) =>
      c.statut === "Client confirmé" &&
      !c.solde_activite_id &&
      c.solde_date === todayStr &&
      !c.solde_paye &&
      (c.solde_rdv_heure || c.solde_rdv_lieu)
  );
  // Même calcul que Suivis > RDV paiements (SuivisView.tsx), pour que le
  // montant affiché dans le pop-up du dashboard soit identique.
  const soldeRestantFor = (c: Client) => {
    const acomptePaye = c.acompte_paye ? Number(c.acompte_montant) || 0 : 0;
    const totalSejour = reservations
      .filter((r) => r.client_id === c.id && r.statut_resa !== "Annulée")
      .reduce((sum, r) => sum + resaTotalMontant(r, c, resaOptions[r.id] || [], resaTarifs[r.id] || []), 0);
    const etapesSum = paiementsEtapes
      .filter((e) => e.client_id === c.id)
      .reduce((s, e) => s + (Number(e.montant) || 0), 0);
    return Math.max(totalSejour - acomptePaye - etapesSum, 0);
  };
  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((k) => (k === key ? null : k)), 1500);
    } catch {
      // clipboard indisponible, ignorer
    }
  };
  const { encaisses: paiementsEncaisses, aPayer: paiementsAPayer } = useMemo(
    () =>
      computePaiementsDuJour(
        clients,
        reservations,
        resaOptions,
        resaTarifs,
        paiementsEtapes,
        todayStr,
        onUpdateClient,
        onMarquerRepriseReglee,
        onReporterReste,
        paiementsPrevus,
        onMarquerPaiementPrevuRegle
      ),
    [
      clients,
      reservations,
      resaOptions,
      resaTarifs,
      paiementsEtapes,
      todayStr,
      onUpdateClient,
      onMarquerRepriseReglee,
      onReporterReste,
      paiementsPrevus,
      onMarquerPaiementPrevuRegle,
    ]
  );
  const callsToday = clients
    .filter((c) => c.prochain_appel_date === todayStr)
    .sort((a, b) => a.prochain_appel_heure.localeCompare(b.prochain_appel_heure));

  // Un prospect non confirmé n'a jamais de vrai pick-up à organiser —
  // même garde que Suivis > Pick-ups (J-1), ratée ici la première fois
  // (incident vécu : Sylvain Mormentyn, prospect, apparaissait quand même
  // dans ce badge/cette carte, 2026-10-19 soir).
  const pickupsMissingTomorrow = reservationsActives(reservations).filter(
    (r) =>
      r.date_debut === tomorrowStr &&
      !r.pickup_reel &&
      !r.pickup_non_requis &&
      clientById(r.client_id)?.statut === "Client confirmé"
  );

  // Même règle que Suivis > Numéros de chambre (SuivisView.tsx) — sinon ce
  // badge comptait les clients arrivant demain à l'hôtel alors que la liste
  // réelle se base sur la date de leur première activité, qui peut être un
  // autre jour : badge non-vide mais liste vide au clic.
  //
  // Ne teste que c.chambre (source de vérité), jamais infos_manquantes :
  // ce tableau est rempli automatiquement par un useEffect (SuivisView.tsx)
  // mais jamais nettoyé quand la chambre est renseignée ensuite (le
  // formulaire ne fait que `onChange({ chambre: ... })`) — un ancien "Room
  // number" y restait indéfiniment et faisait réapparaître ici des clients
  // dont le numéro de chambre était pourtant bien renseigné.
  const firstActivityDateByClient = useMemo(() => firstActivityDateMap(reservations), [reservations]);
  const roomsMissingTomorrow = clients.filter(
    (c) =>
      c.statut === "Client confirmé" &&
      firstActivityDateByClient.get(c.id) === tomorrowStr &&
      !c.chambre &&
      !clientEstAirbnb(c)
  );

  const doublonsNonTraites = clients.filter((c) => c.doublon_possible_id && !c.doublon_traite);

  const billetsEnAttente = reservations
    // Une activité annulée après coup gardait billet_requis à true et
    // continuait d'apparaître ici indéfiniment (voir le même correctif dans
    // SuivisView.tsx > onglet Billets d'avion).
    .filter(
      (r) =>
        r.statut_resa !== "Annulée" &&
        billetRequisEffectif(r) &&
        r.billet_etape !== "termine" &&
        (!r.billet_date || r.billet_date >= todayStr) &&
        clientById(r.client_id)?.statut === "Client confirmé"
    )
    .sort((a, b) => (a.billet_date || "").localeCompare(b.billet_date || ""));

  // Activités pas encore validées (Brouillon) — souvent parce qu'une info
  // requise a été passée à l'ajout (pointure, vol du client…) et jamais
  // complétée depuis. Avant, ces dossiers vivaient dans une carte séparée
  // ("Activités en attente de validation") invisible nulle part ailleurs
  // (ni badge dans le dossier client, ni dans Réservations) et qui ne se
  // videait jamais vraiment : fusionnée dans "Dossiers incomplets", avec la
  // même fenêtre de 14/3 jours que le reste de cette carte (Mélanie,
  // 2026-10-15).
  const activitesBrouillonRaisonsFor = (clientId: string): string[] =>
    reservations
      .filter((r) => r.client_id === clientId && r.statut_resa === "Brouillon")
      .flatMap((r) => {
        const catalogueItem = catalogue.find((a) => a.id === r.catalogue_item_id);
        const raisons = activiteEnAttenteRaisons(r, catalogueItem);
        const titre = cleanActivityTitle(r.nom_activite) || "Activité";
        return (raisons.length > 0 ? raisons : ["à valider"]).map((raison) => `${raison} (${titre})`);
      });

  const auRevoirToday = clients.filter(
    (c) =>
      c.statut === "Client confirmé" && c.date_fin && addDays(c.date_fin, 1) === todayStr && !c.au_revoir_envoye
  );
  const avisToday = clients.filter(
    (c) =>
      c.statut === "Client confirmé" && c.date_fin && addDays(c.date_fin, 7) === todayStr && !c.avis_envoye
  );

  // File de travail réelle de l'équipe : pas tous les prospects sans
  // relance récente (prospectStagnant seul remonte 500+ dossiers,
  // ingérable au quotidien), seulement ceux qui arrivent dans les 15
  // prochains jours ou qui sont déjà sur place (voir prospectRelanceUrgente,
  // resa.ts). Le reste des prospects stagnants reste visible dans le Kanban
  // pour la vue d'ensemble, juste pas dans cette liste à traiter aujourd'hui.
  // Classés par date de séjour d'abord (arrivée la plus proche en tête,
  // repli sur l'estimation Kommo puisque date_debut est presque toujours
  // vide pour un prospect) — c'est ce qui dit concrètement "qui appeler en
  // premier aujourd'hui", pas un score abstrait. Les dossiers sans aucune
  // date (typiquement Programme envoyé / Demande d'infos sans estimation)
  // sont classés après, par ancienneté de silence décroissante.
  const dateTriRelance = (c: Client) => c.date_debut || c.kommo_sejour_debut_estime || "9999-99-99";
  // Une carte prospect qui correspond à un dossier déjà confirmé n'est
  // pas à relancer : la personne a réservé, c'est un doublon que
  // personne n'a encore fusionné (voir lib/doublonsKommo.ts). Elle
  // sortait pourtant en tête des relances avec "62 j sans réponse"
  // (relevé par Mélanie le 2026-12-26, cas Clara THOUVENIN).
  const doublons = useMemo(() => idsProspectsDoublons(clients), [clients]);
  const aRelancer = (c: Client) => prospectRelanceUrgente(c) && !doublons.has(c.id);

  const staleProspects = clients.filter(aRelancer).sort((a, b) => {
    const da = dateTriRelance(a);
    const db = dateTriRelance(b);
    if (da !== db) return da.localeCompare(db);
    return urgenceProspect(b) - urgenceProspect(a);
  });

  // Deuxième rideau, déplié à la demande sous la liste ci-dessus : tous les
  // prospects que prospectRelanceUrgente écarte (sans date de séjour, ou
  // départ à plus de 15 jours), hors dossiers morts. Mesuré le 2026-11-30 :
  // la liste du haut contenait 86 dossiers quand 1 064 prospects ouverts
  // n'apparaissaient nulle part. Affiché par paquets de 20 et sans jamais
  // montrer le total — demande de Mélanie : un total se lit comme une
  // dette, un paquet de 20 comme une tâche.
  // Même exclusion que la liste du haut : le dépliant ne doit pas
  // devenir la planque des doublons écartés juste au-dessus.
  const reserveProspects = trierProspectsReserve(clients).filter((c) => !doublons.has(c.id));
  const RESERVE_PAS = 20;

  // Ouvre la conversation Kommo EN MÊME TEMPS qu'on enregistre la relance.
  // Le message se tape dans Kommo, le bouton se clique dans le CRM : deux
  // outils séparés que rien ne reliait, donc on pouvait très honnêtement
  // cliquer en se disant « j'écris juste après », puis être interrompue.
  // Constaté en vrai le 2026-12-07 : sur 4 relances enregistrées, une seule
  // n'avait aucun message envoyé dans Kommo (lead #22629584, devis à 960 €
  // resté sans suite 25 jours). Avec la conversation ouverte sous les yeux,
  // cliquer sans écrire redevient un geste délibéré.
  const ouvrirKommo = (c: Client) => {
    if (!c.kommo_lead_id) return;
    window.open(`https://autourdesdunes.kommo.com/leads/detail/${c.kommo_lead_id}`, "_blank", "noopener");
  };

  const marquerRelance = (c: Client) => {
    ouvrirKommo(c);
    onUpdateClient(c.id, {
      dernier_contact_date: todayStr,
      nb_relances: (c.nb_relances || 0) + 1,
    });
  };

  // Un client déjà sur place (séjour en cours) n'est jamais "à venir" au
  // sens date_debut >= aujourd'hui, donc sortait entièrement de ce calcul —
  // une activité encore en Brouillon pendant son séjour (ex. île pas
  // choisie pour un speedboat dans 2 jours) devenait invisible du dashboard
  // Direction du jour au lendemain de son arrivée. Compte quand même, mais
  // uniquement via une activité Brouillon (pas via les infos manquantes
  // générales type passeport/acompte, hors scope de ce correctif — Mélanie,
  // 2026-10-15).
  const dejaSurPlace = (c: Client) =>
    !!c.date_debut && !!c.date_fin && c.date_debut <= todayStr && todayStr <= c.date_fin;

  const incompleteUpcoming = clients.filter(
    (c) =>
      c.statut === "Client confirmé" &&
      ((c.date_debut &&
        c.date_debut >= todayStr &&
        c.date_debut <= in14Days &&
        (infosManquantesToutes(c, reservations, [], clientHotels?.[c.id] || []).length > 0 ||
          activitesBrouillonRaisonsFor(c.id).length > 0)) ||
        (dejaSurPlace(c) && activitesBrouillonRaisonsFor(c.id).length > 0))
  );
  // File prioritaire : un dossier incomplet n'y reste que si l'arrivée est
  // proche (3 jours) — au-delà, il y a encore le temps de le compléter sans
  // que ce soit urgent au quotidien. La carte "Dossiers incomplets" garde
  // elle une fenêtre plus large (14 jours) pour donner une vision d'ensemble.
  const in3Days = addDays(todayStr, 3);
  const incompleteUrgent = clients.filter(
    (c) =>
      c.statut === "Client confirmé" &&
      ((c.date_debut &&
        c.date_debut >= todayStr &&
        c.date_debut <= in3Days &&
        (infosManquantesToutes(c, reservations, [], clientHotels?.[c.id] || []).length > 0 ||
          activitesBrouillonRaisonsFor(c.id).length > 0)) ||
        (dejaSurPlace(c) && activitesBrouillonRaisonsFor(c.id).length > 0))
  );

  // Billet d'avion pas encore reçu (étape avant "reçu — à envoyer au
  // client") alors que le vol est dans 15 jours ou moins.
  const billetsUrgents = reservations.filter(
    (r) =>
      // Une activité annulée après coup gardait billet_requis à true et
      // continuait d'apparaître ici indéfiniment (voir le même correctif
      // dans SuivisView.tsx > onglet Billets d'avion).
      r.statut_resa !== "Annulée" &&
      // Un client dont le séjour entier est annulé ne doit plus apparaître
      // ici non plus, même si cette réservation précise n'a pas été
      // individuellement marquée annulée (demande de Mélanie, 2026-10-13).
      // Un prospect non confirmé n'a par définition rien de réel à
      // réserver — élargi de "!== Client annulé" à "=== Client confirmé"
      // pour aussi l'exclure (incident vécu, 2026-10-19).
      clientById(r.client_id)?.statut === "Client confirmé" &&
      billetRequisEffectif(r) &&
      r.billet_etape !== "a_envoyer_client" &&
      r.billet_etape !== "termine" &&
      r.billet_date &&
      r.billet_date >= todayStr &&
      r.billet_date <= addDays(todayStr, 15)
  );
  // Acompte non réglé (quel que soit le mode), arrivée dans la semaine —
  // reste en file d'attente prioritaire tant qu'il y a le temps de relancer
  // calmement (demande de Mélanie, 17/09).
  const in7Days = addDays(todayStr, 7);
  const acompteNonPayeSemaine = clients.filter(
    (c) =>
      c.statut === "Client confirmé" &&
      c.paiement_type === "acompte" &&
      c.acompte_valide &&
      !c.acompte_paye &&
      c.date_debut &&
      c.date_debut >= todayStr &&
      c.date_debut <= in7Days
  );
  // Sous-ensemble le plus proche (< 3 jours) : bascule aussi en Cas urgents,
  // sans sortir de la file d'attente pour autant.
  const acomptesUrgents = acompteNonPayeSemaine.filter((c) => (c.date_debut as string) <= in3Days);

  // Les pick-ups manquants ont déjà leur propre métrique dédiée
  // ("Pick-ups manquants") : les compter aussi dans "Cas urgents" faisait
  // doublon, donc ils en sont exclus ici.
  const urgentCount = rdvToday.length + billetsUrgents.length + acomptesUrgents.length;

  // Lignes du popup "coup d'œil rapide" de "Cas urgents" — même union de
  // sources que urgentCount ci-dessus, reformatées en nom + pourquoi +
  // action.
  const urgentRows = [
    ...rdvToday.map((c) => ({
      key: `rdv-${c.id}`,
      name: c.nom || "Sans nom",
      reason: "RDV de paiement du solde aujourd'hui",
      actionLabel: "Voir la fiche",
      onAction: () => {
        setUrgentModalOpen(false);
        onOpenClient(c.id);
      },
    })),
    ...billetsUrgents.map((r) => {
      const c = clientById(r.client_id);
      return {
        key: `billet-${r.id}`,
        name: c?.nom || "Sans nom",
        reason: `Billet d'avion pas encore reçu — vol le ${fmtDate(r.billet_date)}`,
        actionLabel: "Voir la fiche",
        onAction: () => {
          setUrgentModalOpen(false);
          if (c) onOpenClient(c.id);
        },
      };
    }),
    ...acomptesUrgents.map((c) => ({
      key: `acompte-${c.id}`,
      name: c.nom || "Sans nom",
      reason: `Acompte non réglé — arrivée le ${fmtDate(c.date_debut)}`,
      actionLabel: "Voir la fiche",
      onAction: () => {
        setUrgentModalOpen(false);
        onOpenClient(c.id);
      },
    })),
  ];

  // Pourquoi CE dossier précis est dans la liste — un motif générique
  // "à relancer" ne dit rien de l'urgence réelle (départ imminent vs
  // message précis resté sans réponse), voir prospectRelanceUrgente.
  const motifRelance = (c: Client): string => {
    if (c.statut === "Programme envoyé" || c.statut === "Demande d'infos envoyée") {
      const j = joursSansReponseProspect(c) ?? 0;
      return `${c.statut} depuis ${j} j sans réponse`;
    }
    const debut = c.date_debut || c.kommo_sejour_debut_estime;
    const fin = c.date_fin || c.kommo_sejour_fin_estime;
    if (debut && fin && debut <= todayStr && todayStr <= fin) return "En Égypte actuellement";
    if (debut) {
      const j = Math.round((Date.parse(debut) - Date.parse(todayStr)) / 86400000);
      return j <= 0 ? "Arrivée aujourd'hui" : `Arrive dans ${j} j`;
    }
    return "Sans date connue";
  };

  // Une seule ligne de prospect, partagée par la liste du haut et par le
  // deuxième rideau déplié en dessous — les deux listes doivent se lire et
  // s'utiliser exactement pareil (même badge de motif, même bouton
  // "Marquer comme relancé").
  const renderProspectRow = (c: Client) => (
    <div
      key={c.id}
      onClick={() => setProspectSummaryId(c.id)}
      className="cursor-pointer rounded-md border border-neutral-100 px-3 py-2 text-sm hover:border-neutral-300 hover:bg-[#fafafa]"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span
            className="h-2 w-2 flex-shrink-0 rounded-full"
            style={{ backgroundColor: STATUT_COLORS[c.statut] }}
          />
          <p className="font-medium text-[#171717]">{c.nom || "Sans nom"}</p>
        </div>
        <span className="flex-shrink-0 rounded-full bg-[#8B4531]/10 px-2 py-0.5 text-[11px] font-medium text-[#8B4531]">
          {motifRelance(c)}
        </span>
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-neutral-500">
        <span>{c.canal}</span>
        {c.telephone && <span>{c.telephone}</span>}
        {(() => {
          // Un prospect n'a presque jamais encore de date_debut réelle
          // (posée seulement à la confirmation) — se rabattre sur
          // l'estimation Kommo (kommo_sejour_*_estime), celle-là même qui
          // alimente déjà motifRelance() ci-dessus ("Arrive dans X j"),
          // sinon la date de séjour n'apparaissait jamais ici en pratique.
          const debut = c.date_debut || c.kommo_sejour_debut_estime;
          const fin = c.date_fin || c.kommo_sejour_fin_estime;
          if (!debut) return null;
          return (
            <span>
              {!c.date_debut && "~ "}
              {fmtDate(debut)}
              {fin ? ` → ${fmtDate(fin)}` : ""}
            </span>
          );
        })()}
        {c.kommo_lead_id && (
          <a
            href={`https://autourdesdunes.kommo.com/leads/detail/${c.kommo_lead_id}`}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="font-medium text-[#0F5C56] hover:underline"
          >
            Kommo →
          </a>
        )}
      </div>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          marquerRelance(c);
        }}
        className="mt-1.5 text-xs font-medium text-[#0F5C56] hover:underline"
      >
        Relancer sur Kommo →
      </button>
    </div>
  );

  const incompleteRows = incompleteUpcoming.map((c) => {
    const motifs = [
      ...infosManquantesToutes(c, reservations, [], clientHotels?.[c.id] || []),
      ...activitesBrouillonRaisonsFor(c.id),
    ];
    return {
      key: c.id,
      name: c.nom || "Sans nom",
      reason: `Manque : ${motifs.join(", ")}${
        c.date_debut ? ` — séjour du ${fmtDate(c.date_debut)}${c.date_fin ? ` au ${fmtDate(c.date_fin)}` : ""}` : ""
      }`,
      actionLabel: "Compléter la fiche",
      onAction: () => {
        setIncompleteModalOpen(false);
        onOpenClient(c.id);
      },
    };
  });

  const pickupRows = pickupsMissingTomorrow.map((r) => {
    const c = clientById(r.client_id);
    return {
      key: r.id,
      name: c?.nom || "Sans nom",
      reason: `${cleanActivityTitle(r.nom_activite) || "Activité"} — demain ${fmtDate(r.date_debut)}`,
      actionLabel: "Renseigner le pick-up",
      onAction: () => {
        setPickupsModalOpen(false);
        if (c) onOpenClient(c.id);
      },
    };
  });

  // Total toutes rubriques "Actions rapides" confondues — affiché en cloche
  // en haut de la section pour voir d'un coup d'œil s'il y a quelque chose à
  // traiter, sans avoir à dérouler toute la liste.
  const actionsRapidesTotal =
    callsToday.length +
    roomsMissingTomorrow.length +
    pickupsMissingTomorrow.length +
    rdvToday.length +
    billetsEnAttente.length +
    paiementsAPayer.length +
    auRevoirToday.length +
    avisToday.length;

  const placesRestantesTotal = sharedAlerts.reduce((s, a) => s + a.reste, 0);

  // -- Priority queue: every client needing attention soon, ranked by departure date.
  type QueueRow = { client: Client; motifs: string[] };
  const queueMap = new Map<string, QueueRow>();
  const addToQueue = (c: Client, motif: string) => {
    const existing = queueMap.get(c.id);
    if (existing) existing.motifs.push(motif);
    else queueMap.set(c.id, { client: c, motifs: [motif] });
  };
  // Affiche directement pourquoi le dossier est incomplet (une pastille par
  // info manquante) plutôt qu'un motif générique "Dossier incomplet".
  incompleteUrgent.forEach((c) => {
    // "Room number" a sa propre carte dédiée ("Pick-ups manquants"/"Numéros
    // de chambre" dans Actions rapides) — le compter aussi ici faisait
    // doublon. "Relation grâce à" n'est pas assez urgent pour cette liste
    // (demande de Mélanie, 2026-09-20).
    infosManquantesToutes(c, reservations, [], clientHotels?.[c.id] || [])
      .filter((motif) => motif !== "Room number" && motif !== "Relation grâce à")
      .forEach((motif) => addToQueue(c, motif));
    activitesBrouillonRaisonsFor(c.id).forEach((motif) => addToQueue(c, motif));
  });
  // Les prospects à relancer ont déjà leur propre nombre en haut du tableau
  // de bord ("Prospects à relancer") — les compter aussi ici faisait
  // doublon (demande de Mélanie, 17/09). Idem "RDV paiement" : déjà sa
  // propre carte dédiée dans Actions rapides (demande de Mélanie, 2026-09-20).
  acompteNonPayeSemaine.forEach((c) => addToQueue(c, "Acompte non payé"));
  const priorityQueue = Array.from(queueMap.values()).sort((a, b) =>
    (a.client.date_debut || "9999").localeCompare(b.client.date_debut || "9999")
  );

  const byStatut: Record<string, number> = {};
  clients.forEach((c) => {
    byStatut[c.statut] = (byStatut[c.statut] || 0) + 1;
  });

  // reservationsPourCA, jamais reservationsActives : une activité encore
  // en Brouillon (prix pas finalisé) ne doit jamais gonfler le CA affiché
  // à la Direction, mais une activité annulée payée et non remboursée doit
  // y compter (voir le commentaire sur cette fonction, resa.ts).
  const caTotal = isDirection
    ? reservationsPourCA(reservations).reduce((s, r) => {
        // Un client pas encore chargé (décalage de synchro entre les deux
        // listes) faisait planter tout le tableau de bord (resaTotalMontant
        // lisait client.adultes sur undefined) au lieu de simplement
        // ignorer cette réservation le temps que tout se resynchronise.
        const client = clientById(r.client_id);
        if (!client) return s;
        // Une activité peut être validée isolément sur un prospect sans
        // que son dossier soit confirmé — ne doit jamais compter dans le
        // CA Direction (incident vécu, 2026-10-19/20).
        if (client.statut !== "Client confirmé") return s;
        return s + resaTotalMontant(r, client, resaOptions[r.id] || [], resaTarifs[r.id] || []);
      }, 0)
    : 0;

  const firstName = displayFirstName || firstNameFromEmail(userEmail);

  return (
    <div className="mx-auto max-w-6xl space-y-8 p-8">
      {/* Avant tout le reste : une intégration en panne fausse les
          chiffres affichés juste en dessous (voir integration_sante). */}
      <AlerteIntegrationSante />
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-heading text-[26px] font-semibold text-[#171717]">
            Bonjour {firstName}
          </h1>
          <p className="mt-1.5 text-sm text-[#666666]">
            {today.toLocaleDateString("fr-FR", {
              weekday: "long",
              day: "numeric",
              month: "long",
            })}
            {!isDirection && <span className="mx-2 text-[#eaeaea]">·</span>}
            {isDirection ? null : plannedShift ? (
              <span className="text-[#666666]">
                {plannedShift.statut === "conge"
                  ? "Congé aujourd'hui"
                  : plannedShift.statut === "repos"
                    ? "OFF aujourd'hui"
                    : plannedShift.statut === "superviseur"
                      ? "Superviseur aujourd'hui"
                      : plannedShift.statut === "recup"
                        ? "Récup aujourd'hui"
                        : `Shift aujourd'hui : ${plannedShift.shift_debut} – ${plannedShift.shift_fin}${
                          plannedShift.shift2_debut
                            ? ` / ${plannedShift.shift2_debut} – ${plannedShift.shift2_fin}`
                            : ""
                        }`}
              </span>
            ) : editingShift ? (
              <span className="inline-flex items-center gap-1.5">
                <input
                  type="time"
                  value={shiftDebut}
                  onChange={(e) => setShiftDebut(e.target.value)}
                  className="rounded-[6px] border border-[#eaeaea] px-1.5 py-0.5 text-xs"
                />
                <span className="text-[#666666]">–</span>
                <input
                  type="time"
                  value={shiftFin}
                  onChange={(e) => setShiftFin(e.target.value)}
                  className="rounded-[6px] border border-[#eaeaea] px-1.5 py-0.5 text-xs"
                />
                <button
                  onClick={saveShift}
                  className="ml-1 rounded-[6px] bg-[#171717] px-2.5 py-0.5 text-xs font-medium text-white"
                >
                  OK
                </button>
              </span>
            ) : (
              <button
                onClick={() => setEditingShift(true)}
                className="text-[#0070f3] underline decoration-dotted underline-offset-2"
              >
                {shift && shift.shift_debut && shift.shift_fin
                  ? `Shift aujourd'hui : ${shift.shift_debut} – ${shift.shift_fin}`
                  : "Ajouter ton shift du jour"}
              </button>
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <QuickAddClient
            onCreate={onCreateClient}
            onUpdateClient={onUpdateClient}
            clients={clients}
            onDeleteClient={onDeleteClient}
            onOpenClient={onOpenClient}
            defaultStatut="Client confirmé"
          />
          {/* Un seul style neutre pour les 3 actions secondaires (bordure
              grise, fond blanc) — la couleur ne sert plus qu'à teinter le
              texte, pour un rendu moins "arc-en-ciel" que 3 bordures de
              couleurs différentes côte à côte (demande de Mélanie,
              2026-09-19). Seul "Nouveau client" reste plein (action
              principale). */}
          <button
            onClick={() => setPickClientForActivityOpen(true)}
            className="whitespace-nowrap rounded-[6px] border border-neutral-300 px-3 py-1.5 text-sm font-medium text-[#171717] hover:bg-[#fafafa]"
          >
            + Nouvelle activité
          </button>
          <button
            onClick={() => setPickClientForCancelOpen(true)}
            className="whitespace-nowrap rounded-[6px] border border-neutral-300 px-3 py-1.5 text-sm font-medium text-red-600 hover:bg-red-50"
          >
            Annuler une activité
          </button>
          <button
            onClick={() => setPickClientForRemboursementOpen(true)}
            className="whitespace-nowrap rounded-[6px] border border-neutral-300 px-3 py-1.5 text-sm font-medium text-[#0F5C56] hover:bg-[#0F5C56]/5"
          >
            + Remboursement / avoir
          </button>
          {/* "Voir les remboursements" est une simple navigation (pas une
              action de création) — traité en lien discret plutôt qu'un 5e
              bouton de la même famille, pour alléger la rangée. */}
          <button
            onClick={onOpenRemboursements}
            className="whitespace-nowrap self-center px-2 text-sm font-medium text-[#8B4531] underline decoration-[#C9973E]/50 underline-offset-4 hover:text-[#5C2A1D]"
          >
            Voir les remboursements
          </button>
        </div>
      </div>

      {pickClientForActivityOpen && (
        <PickClientModal
          clients={clients}
          title="Ajouter une activité à un client existant"
          onSelect={(clientId) => {
            setPickClientForActivityOpen(false);
            onOpenClientForNewActivity(clientId);
          }}
          onClose={() => setPickClientForActivityOpen(false)}
        />
      )}

      {pickClientForCancelOpen && (
        <PickClientModal
          clients={clients}
          title="Annuler une activité de quel client ?"
          onSelect={(clientId) => {
            setPickClientForCancelOpen(false);
            onOpenClientForCancelActivity(clientId);
          }}
          onClose={() => setPickClientForCancelOpen(false)}
        />
      )}

      {pickClientForRemboursementOpen && (
        <PickClientModal
          clients={clients}
          title="Ajouter un remboursement/avoir à quel client ?"
          onSelect={(clientId) => {
            setPickClientForRemboursementOpen(false);
            onOpenClientForRemboursement(clientId);
          }}
          onClose={() => setPickClientForRemboursementOpen(false)}
        />
      )}

      {clientsEgyptModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
          onClick={() => setClientsEgyptModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-lg border border-neutral-200 bg-white p-5 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <h2 className="font-heading text-base font-semibold text-[#171717]">
                Clients en Égypte ({clientsInEgypt.length})
              </h2>
              <button
                type="button"
                onClick={() => setClientsEgyptModalOpen(false)}
                className="text-neutral-400 hover:text-[#171717]"
              >
                ✕
              </button>
            </div>
            <div className="mt-3 space-y-1.5">
              {[...clientsInEgypt]
                .sort((a, b) => (a.date_fin || "").localeCompare(b.date_fin || ""))
                .map((c) => {
                  const activitesClient = reservations.filter(
                    (r) => r.client_id === c.id && r.statut_resa !== "Annulée"
                  );
                  const nbActivites = activitesClient.length;
                  const expanded = expandedEgyptClientId === c.id;
                  return (
                    <div key={c.id} className="rounded-md border border-neutral-100 hover:border-[#C9973E]">
                      <div className="flex w-full items-center justify-between gap-2 px-3 py-2 text-sm">
                        <button
                          type="button"
                          onClick={() => {
                            setClientsEgyptModalOpen(false);
                            onOpenClient(c.id);
                          }}
                          className="min-w-0 flex-1 text-left hover:underline"
                        >
                          <span className="font-medium text-[#171717]">{c.nom || "Sans nom"}</span>
                          <span className="ml-2 text-xs text-neutral-500">
                            {fmtDate(c.date_debut)} → {fmtDate(c.date_fin)}
                          </span>
                          <span className="block text-xs text-neutral-500">{paxSummary(c)}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setExpandedEgyptClientId(expanded ? null : c.id)}
                          className="shrink-0 rounded-full bg-[#0F5C56]/10 px-2 py-0.5 text-xs font-medium text-[#0F5C56] hover:bg-[#0F5C56]/20"
                        >
                          {nbActivites} activité{nbActivites > 1 ? "s" : ""} {expanded ? "▲" : "▼"}
                        </button>
                      </div>
                      {expanded && (
                        <div className="border-t border-neutral-100 px-3 py-2">
                          {nbActivites === 0 ? (
                            <p className="text-xs text-neutral-500">Aucune activité réservée.</p>
                          ) : (
                            <ul className="space-y-1">
                              {activitesClient.map((r) => (
                                <li key={r.id} className="text-xs text-neutral-600">
                                  <span className="font-medium text-[#171717]">
                                    {cleanActivityTitle(r.nom_activite) || "Activité"}
                                  </span>{" "}
                                  — {fmtDate(r.date_debut)}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
            </div>
          </div>
        </div>
      )}

      {urgentModalOpen && (
        <InfoListModal title="Cas urgents" rows={urgentRows} onClose={() => setUrgentModalOpen(false)} />
      )}
      {prospectsModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
          onClick={() => setProspectsModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-lg border border-neutral-200 bg-white p-5 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <h2 className="font-heading text-base font-semibold text-[#171717]">
                Prospects à relancer ({staleProspects.length})
              </h2>
              <button
                type="button"
                onClick={() => setProspectsModalOpen(false)}
                className="text-neutral-400 hover:text-[#171717]"
              >
                ✕
              </button>
            </div>
            <div className="mt-3 space-y-2">
              {staleProspects.length === 0 && (
                <p className="text-sm text-neutral-500">Rien à signaler.</p>
              )}
              {staleProspects.map(renderProspectRow)}

              {/* Deuxième rideau : les prospects que la file du haut écarte
                  (sans date de séjour, ou départ à plus de 15 jours). Fermé
                  par défaut et paginé par 20 — on n'affiche jamais le total,
                  demande de Mélanie du 2026-11-30. */}
              {reserveProspects.length > 0 && (
                <div className="space-y-2 border-t border-neutral-100 pt-3">
                  {reserveVisible > 0 && reserveProspects.slice(0, reserveVisible).map(renderProspectRow)}
                  {reserveVisible < reserveProspects.length && (
                    <button
                      type="button"
                      onClick={() => setReserveVisible((n) => n + RESERVE_PAS)}
                      className="w-full rounded-md border border-dashed border-neutral-300 px-3 py-2 text-xs font-medium text-neutral-600 hover:border-[#0F5C56] hover:text-[#0F5C56]"
                    >
                      {reserveVisible === 0
                        ? "+ Voir d'autres prospects"
                        : `+ En voir ${Math.min(RESERVE_PAS, reserveProspects.length - reserveVisible)} de plus`}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      {prospectSummaryId &&
        (() => {
          const c = clients.find((cl) => cl.id === prospectSummaryId);
          if (!c) return null;
          return (
            <ProspectSummaryModal
              client={c}
              onClose={() => setProspectSummaryId(null)}
              onUpdateClient={(patch) => onUpdateClient(c.id, patch)}
              onConfirmClient={() => {
                onUpdateClient(c.id, { statut: "Client confirmé" });
                setProspectSummaryId(null);
              }}
            />
          );
        })()}
      {appelPopupClientId &&
        (() => {
          const c = clients.find((cl) => cl.id === appelPopupClientId);
          if (!c) return null;
          return (
            <AppelInfoModal
              client={c}
              onClose={() => setAppelPopupClientId(null)}
              onOpenDossier={() => {
                setAppelPopupClientId(null);
                onOpenClient(c.id);
              }}
              onMarquerFait={() => {
                onUpdateClient(c.id, {
                  prochain_appel_date: null,
                  prochain_appel_heure: "",
                  prochain_appel_fuseau: "france",
                  prochain_appel_plateforme: "",
                  prochain_appel_confirme: false,
                });
                setAppelPopupClientId(null);
              }}
            />
          );
        })()}
      {rdvPopupClientId &&
        (() => {
          const c = clients.find((cl) => cl.id === rdvPopupClientId);
          if (!c) return null;
          return (
            <RdvPaiementModal
              c={c}
              montant={soldeRestantFor(c)}
              clientHotels={clientHotels?.[c.id] || []}
              copiedKey={copiedKey}
              onCopy={copyText}
              onOpenClient={onOpenClient}
              onClose={() => setRdvPopupClientId(null)}
            />
          );
        })()}
      {rdvListModalOpen && (
        <InfoListModal
          title="RDV paiements aujourd'hui"
          rows={rdvToday.map((c) => ({
            key: c.id,
            name: c.nom || "Sans nom",
            reason: `${c.solde_rdv_heure || "heure ?"} — ${
              hotelDuRdv(clientHotels?.[c.id] || [], c) || "Hôtel ?"
            } — ${
              libelleModeRdvCourt(c.solde_mode) || "moyen de paiement ?"
            }${estPaiementCb(c.solde_mode) ? ` — ${BADGE_TERMINAL_CB}` : ""}`,
            actionLabel: "Voir le RDV",
            onAction: () => {
              setRdvListModalOpen(false);
              setRdvPopupClientId(c.id);
            },
          }))}
          onClose={() => setRdvListModalOpen(false)}
        />
      )}
      {incompleteModalOpen && (
        <InfoListModal
          title="Dossiers incomplets"
          rows={incompleteRows}
          onClose={() => setIncompleteModalOpen(false)}
        />
      )}
      {pickupsModalOpen && (
        <InfoListModal
          title="Pick-ups manquants"
          rows={pickupRows}
          onClose={() => setPickupsModalOpen(false)}
        />
      )}

      {showTeamShiftsToday && (
        <div className="rounded-[10px] border border-[#eaeaea] bg-white p-4">
          <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-400">
            Qui travaille aujourd&apos;hui
          </div>
          {(() => {
            const todaysShifts = teamPlanningShifts
              .filter((s) => s.date === todayStr && (s.statut === "travail" || s.statut === "superviseur"))
              .map((s) => ({
                shift: s,
                profile: teamProfiles.find((p) => p.id === s.user_id),
              }))
              .filter((x) => x.profile)
              .sort((a, b) => a.shift.shift_debut.localeCompare(b.shift.shift_debut));
            if (!todaysShifts.length) {
              return <p className="text-sm text-[#666666]">Aucun shift renseigné pour aujourd&apos;hui.</p>;
            }
            return (
              <ul className="space-y-1 text-sm">
                {todaysShifts.map(({ shift, profile }) => (
                  <li key={shift.id} className="flex items-center gap-2 text-[#171717]">
                    <span className="font-medium">{profile!.prenom || profile!.email}</span>
                    <span className="text-[#666666]">
                      {shift.statut === "superviseur"
                        ? "Superviseur"
                        : `${shift.shift_debut} – ${shift.shift_fin}${
                            shift.shift2_debut ? ` / ${shift.shift2_debut} – ${shift.shift2_fin}` : ""
                          }`}
                    </span>
                  </li>
                ))}
              </ul>
            );
          })()}
        </div>
      )}

      <div className="flex">
        <Metric
          first
          label="Clients en Égypte"
          value={String(clientsInEgypt.length)}
          tone="green"
          onClick={clientsInEgypt.length > 0 ? () => setClientsEgyptModalOpen(true) : undefined}
        />
        <Metric
          label="Cas urgents"
          value={String(urgentCount)}
          sub={urgentCount > 0 ? "à traiter" : "rien pour l'instant"}
          tone="error"
          onClick={urgentCount > 0 ? () => setUrgentModalOpen(true) : undefined}
        />
        <Metric
          label="Prospects à relancer"
          value={String(staleProspects.length)}
          // Pas de borne à 14 jours ici (contrairement à "Dossiers
          // incomplets" juste après) — le seuil de relance dépend de la
          // proximité du séjour (2/5/10 jours sans contact), sans plafond
          // sur la date d'arrivée elle-même.
          sub="sans relance récente"
          tone="blue"
          onClick={staleProspects.length > 0 ? () => setProspectsModalOpen(true) : undefined}
        />
        <Metric
          label="Dossiers incomplets"
          value={String(incompleteUpcoming.length)}
          sub="arrivée < 14 j"
          tone="yellow"
          onClick={incompleteUpcoming.length > 0 ? () => setIncompleteModalOpen(true) : undefined}
        />
        <Metric
          label="Pick-ups manquants"
          value={String(pickupsMissingTomorrow.length)}
          sub="demain"
          tone="orange"
          onClick={pickupsMissingTomorrow.length > 0 ? () => setPickupsModalOpen(true) : undefined}
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <div className="flex items-center justify-between">
            <h2 className="font-heading text-lg font-semibold text-[#171717]">
              File d&apos;attente prioritaire
            </h2>
            <span className="font-amounts text-xs font-medium text-[#666666]">
              {priorityQueue.length +
                (paypalPaiementsNonRattaches > 0 ? 1 : 0) +
                (doublonsNonTraites.length > 0 ? 1 : 0)}{" "}
              dossier(s)
            </span>
          </div>
          <div
            className={
              priorityQueue.length === 0 &&
              paypalPaiementsNonRattaches === 0 &&
              doublonsNonTraites.length === 0
                ? "py-10 text-center text-sm text-[#666666]"
                : "overflow-hidden rounded-[6px] border border-[#eaeaea] bg-white"
            }
          >
            {priorityQueue.length === 0 &&
            paypalPaiementsNonRattaches === 0 &&
            doublonsNonTraites.length === 0 ? (
              "Rien de prioritaire pour l'instant."
            ) : (
              <>
              {/* En dessous de sm, un tableau à 4 colonnes fixes ne rentre
                  jamais sur un téléphone — on retombe sur une carte par
                  ligne, avec exactement les mêmes actions au clic. */}
              <div className="divide-y divide-[#eaeaea] sm:hidden">
                {doublonsNonTraites.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onOpenClient(doublonsNonTraites[0].id)}
                    className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-[#fafafa]"
                  >
                    <div className="flex h-[34px] w-[34px] flex-shrink-0 items-center justify-center rounded-full bg-[#171717] text-base text-white">
                      ⚠
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-[#171717]">
                        {doublonsNonTraites.length} doublon{doublonsNonTraites.length > 1 ? "s" : ""}{" "}
                        probable{doublonsNonTraites.length > 1 ? "s" : ""} à vérifier
                      </p>
                      <span className="mt-1 inline-block whitespace-nowrap rounded-[4px] border border-[#eaeaea] bg-[#fafafa] px-2 py-0.5 text-[11px] text-[#171717]">
                        Doublon
                      </span>
                    </div>
                  </button>
                )}
                {paypalPaiementsNonRattaches > 0 && (
                  <button
                    type="button"
                    onClick={onOpenPaypalPaiements}
                    className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-[#fafafa]"
                  >
                    <div className="flex h-[34px] w-[34px] flex-shrink-0 items-center justify-center rounded-full bg-[#171717] text-base text-white">
                      💰
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-[#171717]">
                        {paypalPaiementsNonRattaches} paiement{paypalPaiementsNonRattaches > 1 ? "s" : ""}{" "}
                        PayPal à rattacher
                      </p>
                      <span className="mt-1 inline-block whitespace-nowrap rounded-[4px] border border-[#eaeaea] bg-[#fafafa] px-2 py-0.5 text-[11px] text-[#171717]">
                        PayPal
                      </span>
                    </div>
                  </button>
                )}
                {priorityQueue.slice(0, 10).map(({ client, motifs }) => (
                  <div
                    key={client.id}
                    onClick={() =>
                      motifs.includes("RDV paiement")
                        ? onOpenRdvPaiements()
                        : onOpenClient(client.id)
                    }
                    className="flex cursor-pointer items-start gap-3 px-4 py-3 hover:bg-[#fafafa]"
                  >
                    <Avatar name={client.nom || "Sans nom"} />
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-[#171717]">{client.nom || "Sans nom"}</p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span
                          className="text-[11px] font-medium"
                          style={{ color: STATUT_COLORS[client.statut] }}
                        >
                          {client.statut}
                        </span>
                        <span className="font-amounts text-[11px] text-[#666666]">
                          {fmtDate(client.date_debut)}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {motifs.map((m) => (
                          <span
                            key={m}
                            className="whitespace-nowrap rounded-[4px] border border-[#eaeaea] bg-[#fafafa] px-2 py-0.5 text-[11px] text-[#171717]"
                          >
                            {m}
                            {m === "À relancer" && client.nb_relances > 0
                              ? ` (${client.nb_relances})`
                              : ""}
                          </span>
                        ))}
                      </div>
                    </div>
                    {motifs.includes("À relancer") && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          marquerRelance(client);
                        }}
                        className="flex-shrink-0 whitespace-nowrap rounded-[6px] bg-[#171717] px-2.5 py-1 text-xs font-medium text-white hover:opacity-90"
                      >
                        Relancé
                      </button>
                    )}
                  </div>
                ))}
              </div>
              <table className="hidden w-full text-sm sm:table">
                <thead>
                  <tr className="text-left text-[10px] font-semibold uppercase tracking-wide text-[#666666]">
                    <th className="px-5 pb-3 pt-5 font-medium">Client</th>
                    <th className="px-3 pb-3 pt-5 font-medium">Arrivée</th>
                    <th className="px-3 pb-3 pt-5 font-medium">Motif</th>
                    <th className="px-5 pb-3 pt-5" />
                  </tr>
                </thead>
                <tbody>
                  {doublonsNonTraites.length > 0 && (
                    <tr
                      onClick={() => onOpenClient(doublonsNonTraites[0].id)}
                      className="cursor-pointer border-t border-[#eaeaea] hover:bg-[#fafafa]"
                    >
                      <td className="px-5 py-3" colSpan={2}>
                        <div className="flex items-center gap-3">
                          <div className="flex h-[34px] w-[34px] flex-shrink-0 items-center justify-center rounded-full bg-[#171717] text-base text-white">
                            ⚠
                          </div>
                          <p className="font-medium text-[#171717]">
                            {doublonsNonTraites.length} doublon{doublonsNonTraites.length > 1 ? "s" : ""}{" "}
                            probable{doublonsNonTraites.length > 1 ? "s" : ""} à vérifier
                          </p>
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap gap-1">
                          <span className="whitespace-nowrap rounded-[4px] border border-[#eaeaea] bg-[#fafafa] px-2 py-0.5 text-[11px] text-[#171717]">
                            Doublon
                          </span>
                        </div>
                      </td>
                      <td className="px-5 py-3" />
                    </tr>
                  )}
                  {paypalPaiementsNonRattaches > 0 && (
                    <tr
                      onClick={onOpenPaypalPaiements}
                      className="cursor-pointer border-t border-[#eaeaea] hover:bg-[#fafafa]"
                    >
                      <td className="px-5 py-3" colSpan={2}>
                        <div className="flex items-center gap-3">
                          <div className="flex h-[34px] w-[34px] flex-shrink-0 items-center justify-center rounded-full bg-[#171717] text-base text-white">
                            💰
                          </div>
                          <p className="font-medium text-[#171717]">
                            {paypalPaiementsNonRattaches} paiement{paypalPaiementsNonRattaches > 1 ? "s" : ""}{" "}
                            PayPal à rattacher
                          </p>
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap gap-1">
                          <span className="whitespace-nowrap rounded-[4px] border border-[#eaeaea] bg-[#fafafa] px-2 py-0.5 text-[11px] text-[#171717]">
                            PayPal
                          </span>
                        </div>
                      </td>
                      <td className="px-5 py-3" />
                    </tr>
                  )}
                  {priorityQueue.slice(0, 10).map(({ client, motifs }) => (
                    <tr
                      key={client.id}
                      onClick={() =>
                        motifs.includes("RDV paiement")
                          ? onOpenRdvPaiements()
                          : onOpenClient(client.id)
                      }
                      className="cursor-pointer border-t border-[#eaeaea] hover:bg-[#fafafa]"
                    >
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-3">
                          <Avatar name={client.nom || "Sans nom"} />
                          <div>
                            <p className="font-medium text-[#171717]">
                              {client.nom || "Sans nom"}
                            </p>
                            <p
                              className="text-[11px] font-medium"
                              style={{ color: STATUT_COLORS[client.statut] }}
                            >
                              {client.statut}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="font-amounts px-3 py-3 text-[#666666]">
                        {fmtDate(client.date_debut)}
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap gap-1">
                          {motifs.map((m) => (
                            <span
                              key={m}
                              className="whitespace-nowrap rounded-[4px] border border-[#eaeaea] bg-[#fafafa] px-2 py-0.5 text-[11px] text-[#171717]"
                            >
                              {m}
                              {m === "À relancer" && client.nb_relances > 0
                                ? ` (${client.nb_relances})`
                                : ""}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-5 py-3 text-right">
                        {motifs.includes("À relancer") ? (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              marquerRelance(client);
                            }}
                            className="whitespace-nowrap rounded-[6px] bg-[#171717] px-3 py-1 text-xs font-medium text-white hover:opacity-90"
                          >
                            Relancé aujourd&apos;hui
                          </button>
                        ) : (
                          <span className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-[#666666]">
                            ›
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </>
            )}
          </div>
          {priorityQueue.length > 0 && (
            <div className="flex items-center justify-between rounded-[6px] border border-[#eaeaea] bg-[#fafafa] px-5 py-4 text-sm text-[#171717]">
              <span>
                {priorityQueue.length} dossier(s) à traiter — commence par les arrivées les plus
                proches.
              </span>
            </div>
          )}
          <TeamNotes monNom={firstName} />
        </div>

        <div className="space-y-6">
          {sharedAlerts.length > 0 && (
            <div>
              <h2 className="mb-3 font-heading text-lg font-semibold text-[#171717]">
                Sorties partagées
              </h2>
              <div className="overflow-hidden rounded-[6px] border border-[#eaeaea] bg-white">
                <ActionRow
                  icon="users"
                  title={`${sharedAlerts.length} sortie${sharedAlerts.length > 1 ? "s" : ""} avec des places libres`}
                  sub={`${placesRestantesTotal} place${placesRestantesTotal > 1 ? "s" : ""} restante${
                    placesRestantesTotal > 1 ? "s" : ""
                  } au total`}
                  onClick={onRevoirPlacesRestantes}
                />
              </div>
            </div>
          )}

          <div>
            <div className="mb-3 flex items-center gap-2">
              <h2 className="font-heading text-lg font-semibold text-[#171717]">Actions rapides</h2>
              {actionsRapidesTotal > 0 && (
                <span className="flex items-center gap-1 rounded-full bg-red-500 px-2 py-0.5 text-[11px] font-semibold text-white">
                  🔔 {actionsRapidesTotal}
                </span>
              )}
            </div>
            <div className="divide-y divide-[#eaeaea] overflow-hidden rounded-[6px] border border-[#eaeaea] bg-white">
              {callsToday.map((c) => (
                <ActionRow
                  key={"call-" + c.id}
                  icon="phone"
                  title={`Appel à ${c.prochain_appel_heure || "?"}`}
                  sub={c.nom || "Sans nom"}
                  onClick={() => setAppelPopupClientId(c.id)}
                />
              ))}
              {/* Chaque ligne ne s'affiche plus que s'il y a vraiment
                  quelque chose en attente — sinon la liste restait pleine
                  de lignes "Rien à…"/"Aucun…" tous les jours, noyant les
                  vraies alertes (demande de Mélanie, 2026-09-19). */}
              {roomsMissingTomorrow.length > 0 && (
                <ActionRow
                  icon="key"
                  title="Numéros de chambre manquants"
                  sub={`${roomsMissingTomorrow.length} client(s) — 1ère activité demain`}
                  count={roomsMissingTomorrow.length}
                  onClick={onOpenNumerosChambre}
                />
              )}
              {pickupsMissingTomorrow.length > 0 && (
                <ActionRow
                  icon="car"
                  title="Pick-ups à ajouter"
                  sub={`${pickupsMissingTomorrow.length} activité(s) demain`}
                  count={pickupsMissingTomorrow.length}
                  onClick={onOpenPickupsChambres}
                />
              )}
              {rdvToday.length > 0 && (
                <ActionRow
                  icon="wallet"
                  title="RDV paiements aujourd'hui"
                  sub={`${rdvToday.length} rendez-vous`}
                  count={rdvToday.length}
                  onClick={() =>
                    rdvToday.length === 1
                      ? setRdvPopupClientId(rdvToday[0].id)
                      : setRdvListModalOpen(true)
                  }
                />
              )}
              {billetsEnAttente.length > 0 && (
                <ActionRow
                  icon="plane"
                  title="Billets d'avion en attente"
                  sub={
                    billetsEnAttente
                      .slice(0, 3)
                      .map((r) => {
                        const c = clients.find((cl) => cl.id === r.client_id);
                        return `${c?.nom || "?"} — ${fmtDate(r.billet_date)}`;
                      })
                      .join(" · ") + (billetsEnAttente.length > 3 ? "…" : "")
                  }
                  count={billetsEnAttente.length}
                  onClick={onOpenBilletsAvion}
                />
              )}
              {paiementsAPayer.length > 0 && (
                <ActionRow
                  icon="check"
                  title="Paiements du jour"
                  sub={`${paiementsAPayer.length} à payer aujourd'hui`}
                  count={paiementsAPayer.length}
                  onClick={() => setShowPaiementsDuJourModal(true)}
                />
              )}
              {auRevoirToday.length > 0 && (
                <ActionRow
                  icon="wave"
                  title="Messages au revoir"
                  sub={`${auRevoirToday.length} à envoyer`}
                  count={auRevoirToday.length}
                  onClick={onOpenAuRevoir}
                />
              )}
              {avisToday.length > 0 && (
                <ActionRow
                  icon="star"
                  title="Demandes d'avis"
                  sub={`${avisToday.length} à envoyer`}
                  count={avisToday.length}
                  onClick={onOpenAvisClients}
                />
              )}
              {actionsRapidesTotal === 0 && (
                <div className="px-5 py-6 text-center text-sm text-neutral-400">
                  Rien en attente pour l&apos;instant ✔️
                </div>
              )}
            </div>
          </div>

          <div>
            <h2 className="font-heading mb-3 text-lg font-semibold text-[#171717]">
              Répartition par statut
            </h2>
            <DonutChart
              centerLabel="clients"
              data={STATUTS.map((s) => ({
                label: s,
                value: byStatut[s] || 0,
                color: STATUT_COLORS[s],
              }))}
            />
          </div>

          {isDirection && (
            <div>
              <p className="text-[11px] font-medium text-[#666666]">CA (activités)</p>
              <p className="font-amounts mt-1.5 text-[28px] font-bold leading-none text-[#171717]">
                {euros(caTotal)} €
              </p>
            </div>
          )}
        </div>
      </div>

      {showPaiementsDuJourModal && (
        <PaiementsDuJourModal
          encaisses={paiementsEncaisses}
          aPayer={paiementsAPayer}
          reservations={reservations}
          resaOptions={resaOptions}
          resaTarifs={resaTarifs}
          paiementsEtapes={paiementsEtapes}
          onUpdateReservation={onUpdateReservation}
          onOpenClient={(id) => {
            setShowPaiementsDuJourModal(false);
            onOpenClient(id);
          }}
          onOpenClientForPaiements={(id) => {
            setShowPaiementsDuJourModal(false);
            onOpenClientForPaiements(id);
          }}
          onClose={() => setShowPaiementsDuJourModal(false)}
        />
      )}
    </div>
  );
}
