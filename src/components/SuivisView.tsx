"use client";

import { useEffect, useState } from "react";
import {
  CatalogueItem,
  CatalogueOption,
  CatalogueTarif,
  CatalogueTransfertTarif,
  Client,
  ClientHotel,
  DemandeReservation,
  PaiementEtape,
  PaiementPrevu,
  Pack,
  PaypalPaiement,
  PlanningShift,
  Profile,
  Remboursement,
  Reservation,
  ReservationOption,
  ReservationTarif,
  Verification,
} from "@/lib/types";
import { addDays, localDateStr } from "@/lib/dates";
import { fmtDateLong } from "@/lib/planningViewFormat";
import { deaccent } from "@/lib/deaccent";
import { hotelDuRdv } from "@/lib/hotelHelp";
import { fraisOffertsDuMois } from "@/lib/fraisPaypal";
import {
  BADGE_TERMINAL_CB,
  estPaiementCb,
  fraisCb,
  libelleModeRdvCourt,
  montantAEncaisser,
} from "@/lib/paiementRdv";
import { CANAUX } from "@/lib/constants";
import {
  acompteWaitingWarning,
  activitePaiementWarning,
  agesLabel,
  billetAttenteBadge,
  billetEtapeShortLabel,
  billetRequisEffectif,
  cleanActivityTitle,
  estDossierNonVerifie,
  prochaineActiviteDate,
  firstActivityDateMap,
  isLeCaireEnAvion,
  missingChampsFor,
  paiementBadge,
  participantsFor,
  resaTotalMontant,
} from "@/lib/resa";
import { dernierChangementDossier } from "@/lib/dossierChecklist";
import { checklistVisibleFor, staleChecklistCodes } from "@/lib/dossierChecklistGenerale";
import { clientEstAirbnb } from "@/lib/infosManquantes";
import { profileName, profilesOnShiftAt } from "@/lib/planning";
import { createClient } from "@/lib/supabase/client";
import { getCurrentUserNom } from "@/lib/currentUser";
import MarquerRembourseModal from "@/components/MarquerRembourseModal";
import FlyerPickupDownloadLink from "@/components/FlyerPickupDownloadLink";
import RemboursementSummaryCard from "@/components/RemboursementSummaryCard";
import { AvisStatutSelector, ClientNameLink, DateRangeBadge } from "@/components/suivis/SuivisPrimitives";
import {
  auRevoirMessage,
  avisMessage,
  daysBetween,
  euros,
  fmtDate,
  fmtDDMM,
  fmtDayColumn,
  fmtMonthLabel,
  pickupClientMessage,
  pickupMissingTeamMessage,
} from "@/lib/suivisFormat";
import {
  ActiviteEnAttenteDetailModal,
  AppelRow,
  AttenteRow,
  BilletDetailModal,
  PaypalHistorique,
  PaypalPaiementRow,
  PickupActivityCard,
  RdvPaiementModal,
  RemboursementCard,
} from "@/components/suivis/SuivisRows";
import VerifDossierDrawer from "@/components/suivis/VerifDossierDrawer";
import DemandesSiteView from "@/components/suivis/DemandesSiteView";
import HotelsAValiderView from "@/components/suivis/HotelsAValiderView";
import DoublonsAView from "@/components/DoublonsAView";
import MessagerieView from "@/components/suivis/MessagerieView";

// Bloc copié-collé pour Hossam — le nom complet doit être recopié tel quel
// (comme au passeport) pour éviter toute faute transmise au prestataire.
// Deux niveaux : "important" doit sauter aux yeux tout de suite (ça touche
// le client directement, ou c'est urgent), "suivi_du_suivi" est du
// contrôle/admin en second plan — pas moins nécessaire, juste pas la
// première chose à regarder en ouvrant Suivis.
// labelAr : traduction arabe affichée en plus pour l'équipe Égypte
// (Hossam, Bodé) — voir `arabicMode` dans AppShell.tsx.
export const SUIVIS_SUBS = [
  { key: "demandes_site", label: "Demandes du site", labelAr: "طلبات الموقع", groupe: "important" },
  { key: "messagerie", label: "Messagerie", labelAr: "الرسائل", groupe: "important" },
  { key: "hotels_a_valider", label: "Hôtels à valider", labelAr: "فنادق للتحقق", groupe: "suivi_du_suivi" },
  { key: "j1", label: "Pick-ups (J-1)", labelAr: "الاستقبال (ي-1)", groupe: "important" },
  { key: "chambres", label: "Numéros de chambre", labelAr: "أرقام الغرف", groupe: "important" },
  { key: "rdv", label: "RDV paiements", labelAr: "مواعيد الدفع", groupe: "important" },
  { key: "appels", label: "Appels", labelAr: "المكالمات", groupe: "important" },
  { key: "billets", label: "Billets d'avion", labelAr: "تذاكر الطيران", groupe: "important" },
  { key: "paypal", label: "Paiements PayPal", labelAr: "مدفوعات PayPal", groupe: "important" },
  { key: "verifs", label: "Vérification de dossier", labelAr: "التحقق من الملف", groupe: "suivi_du_suivi" },
  { key: "activites", label: "Activités en attente", labelAr: "الأنشطة المعلقة", groupe: "suivi_du_suivi" },
  {
    key: "attente48h",
    label: "Client sans réponse depuis 48h",
    labelAr: "عميل بدون رد منذ 48 ساعة",
    groupe: "suivi_du_suivi",
  },
  { key: "aurevoir", label: "Au revoir", labelAr: "رسالة الوداع", groupe: "suivi_du_suivi" },
  { key: "avis", label: "Avis clients", labelAr: "آراء العملاء", groupe: "suivi_du_suivi" },
  // Remplace la pop-up "Doublon possible", qui s'ouvrait à chaque
  // chargement et bloquait l'écran (demande de Mélanie, 2026-12-26).
  { key: "doublons", label: "Doublons à trancher", labelAr: "تكرارات للمراجعة", groupe: "suivi_du_suivi" },
] as const;

// "remb" n'apparaît plus dans le sous-menu Suivi (retiré à la demande de
// Mélanie, déplacé vers le dashboard et dupliqué dans Direction) mais reste
// une valeur valide de sub — SuivisView sait toujours l'afficher.
export type SuivisSub = (typeof SUIVIS_SUBS)[number]["key"] | "remb";

export default function SuivisView({
  sub,
  clients,
  reservations,
  resaOptions,
  resaTarifs,
  paiementsEtapes = [],
  paiementsPrevus = [],
  remboursements,
  onUpdateRemboursement,
  onDeleteRemboursement,
  isDirection = false,
  verifications,
  paypalPaiements,
  onRattacherPaiement,
  onMasquerPaiement,
  profiles,
  currentUserId,
  planningShifts,
  catalogue,
  onUpdateClient,
  onUpdateReservation,
  onFusionnerDoublon,
  onOpenClient,
  initialRdvModalClientId,
  initialBilletId,
  onOpenReservationActivity,
  onAddClient,
  catalogueTarifs,
  transfertTarifs,
  catalogueOptions,
  packs,
  onDeleteClientById,
  onDuplicateAsNewStay,
  onOpenHelp,
  clientHotels = {},
  demandes = [],
  onCreerDossierDepuisDemande,
  onMarquerDemandeStatut,
}: {
  sub: SuivisSub;
  clients: Client[];
  // Étapes du circuit multi-hôtels, par client : le RDV paiement affiche
  // l'hôtel du jour plutôt qu'un client.hotel vide (séjour à plusieurs
  // hôtels).
  clientHotels?: Record<string, ClientHotel[]>;
  reservations: Reservation[];
  resaOptions: Record<string, ReservationOption[]>;
  resaTarifs: Record<string, ReservationTarif[]>;
  paiementsEtapes?: PaiementEtape[];
  paiementsPrevus?: PaiementPrevu[];
  remboursements: Remboursement[];
  onUpdateRemboursement: (id: string, patch: Partial<Remboursement>) => void;
  onDeleteRemboursement?: (id: string) => void;
  isDirection?: boolean;
  verifications: Verification[];
  paypalPaiements: PaypalPaiement[];
  onRattacherPaiement: (
    paiementId: string,
    clientId: string,
    type: "acompte" | "etape" | "solde" | "reprise",
    // true = l'agence prend les frais PayPal à sa charge (voir
    // lib/fraisPaypal.ts). Toujours false quand il n'y a pas de frais.
    fraisOfferts: boolean
  ) => void;
  onMasquerPaiement?: (paiementId: string) => void;
  profiles: Profile[];
  currentUserId: string;
  planningShifts: PlanningShift[];
  catalogue: CatalogueItem[];
  onUpdateClient: (id: string, patch: Partial<Client>) => void;
  onUpdateReservation: (id: string, patch: Partial<Reservation>) => void;
  onFusionnerDoublon?: (idGarde: string, idRetire: string) => Promise<void>;
  onOpenClient: (id: string) => void;
  initialRdvModalClientId?: string | null;
  initialBilletId?: string | null;
  onOpenReservationActivity: (reservationId: string) => void;
  // Optionnel : permet de créer un nouveau prospect directement depuis
  // Suivis > Appels quand la personne à rappeler n'existe pas encore dans
  // le CRM (ex. contact pris en direct, pas encore passé par Kommo).
  onAddClient?: (quick: {
    nom: string;
    telephone: string;
    canal: string;
    statut?: "Prospect" | "Client confirmé";
  }) => Promise<Client | null>;
  // Pour le panneau "Vérification de dossier" (sub === "verifs"), qui
  // embarque la vraie fiche client (ClientDetail) à côté de la checklist —
  // tout ce que ClientDetail attend en plus de ce que SuivisView reçoit
  // déjà, voir VerifDossierDrawer.
  catalogueTarifs?: Record<string, CatalogueTarif[]>;
  transfertTarifs?: Record<string, CatalogueTransfertTarif[]>;
  catalogueOptions?: Record<string, CatalogueOption[]>;
  packs?: Pack[];
  onDeleteClientById?: (id: string) => Promise<boolean> | void;
  onDuplicateAsNewStay?: (source: Client) => void;
  onOpenHelp?: () => void;
  demandes?: DemandeReservation[];
  onCreerDossierDepuisDemande?: (demande: DemandeReservation) => void;
  onMarquerDemandeStatut?: (id: string, statut: DemandeReservation["statut"]) => void;
}) {
  const supabase = createClient();
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [openRembModalId, setOpenRembModalId] = useState<string | null>(null);
  // Repliées par défaut (demande de Mélanie, 2026-09-19) — ce sont les 3
  // catégories "pas urgentes maintenant" de Suivis > Avis clients (déjà
  // traité récemment ou pas encore d'actualité), contrairement à "à envoyer"
  // qui doit rester visible d'emblée.
  const [avisEnvoyesOuvert, setAvisEnvoyesOuvert] = useState(false);
  // Repliée par défaut — une fois qu'un pick-up est marqué "non requis", pas
  // besoin de l'avoir sous les yeux en permanence (seul le bouton "Annuler"
  // doit rester accessible en cas d'erreur).
  const [pickupsNonRequisOuvert, setPickupsNonRequisOuvert] = useState(false);
  const [avisNePasDemanderOuvert, setAvisNePasDemanderOuvert] = useState(false);
  const [avisUpcomingOuvert, setAvisUpcomingOuvert] = useState(false);
  // Même logique pour Suivis > Au revoir (demande de Mélanie, 2026-09-19).
  const [auRevoirEnvoyesOuvert, setAuRevoirEnvoyesOuvert] = useState(false);
  const [auRevoirUpcomingOuvert, setAuRevoirUpcomingOuvert] = useState(false);
  const [marquerRembourseIds, setMarquerRembourseIds] = useState<string[] | null>(null);
  // Retire une carte de la liste dès validation, sans attendre le prochain
  // rafraîchissement automatique (25s, voir AppShell.tsx) — la vraie source
  // de vérité reste la table verifications, ceci est juste un affichage
  // optimiste local.
  const [dossiersVerifiesMaintenant, setDossiersVerifiesMaintenant] = useState<Set<string>>(new Set());
  // Client dont le dossier est ouvert dans le panneau de vérification
  // (checklist + vraie fiche côte à côte) — voir VerifDossierDrawer.
  const [verifDrawerClientId, setVerifDrawerClientId] = useState<string | null>(null);
  // Cases déjà cochées par client — pour afficher un badge "en attente
  // (X/Y)" directement dans la liste "Dossiers à vérifier", sans attendre
  // d'ouvrir le panneau (demande de Mélanie, 2026-10-29).
  const [verifCoches, setVerifCoches] = useState<Record<string, Set<string>>>({});
  const [newAppelClientId, setNewAppelClientId] = useState("");
  // Recherche tapée au clavier (nom du client) pour retrouver vite un
  // pick-up précis dans la liste des manquants — même besoin que la
  // recherche "Appels" juste en dessous, la liste peut être longue.
  const [pickupSearch, setPickupSearch] = useState("");
  // Recherche tapée au clavier (nom du client) dans "Vérification de
  // dossier" — même besoin que pickupSearch/appelQuery juste en dessous
  // (demande de Mélanie, 2026-10-29).
  const [verifSearch, setVerifSearch] = useState("");
  // Recherche tapée au clavier (nom du client/prospect) pour programmer un
  // appel — le <select> listant les ~1500 clients était inutilisable pour
  // retrouver quelqu'un (demande de Mélanie, 2026-10-08).
  const [appelQuery, setAppelQuery] = useState("");
  const [appelNouveauContact, setAppelNouveauContact] = useState(false);
  const [appelNouveauNom, setAppelNouveauNom] = useState("");
  const [appelNouveauCanal, setAppelNouveauCanal] = useState<string>("WhatsApp");
  const [appelNouveauCoordonnee, setAppelNouveauCoordonnee] = useState("");
  const appelMatches =
    !appelNouveauContact && appelQuery.trim().length >= 2
      ? clients
          .filter((c) =>
            deaccent((c.nom || "").toLowerCase()).includes(deaccent(appelQuery.trim().toLowerCase()))
          )
          .slice(0, 8)
      : [];
  const appelClientChoisi = clients.find((c) => c.id === newAppelClientId) || null;
  const [pickupDrafts, setPickupDrafts] = useState<Record<string, string>>({});
  // Coché quand le pick-up saisi a en fait lieu la veille au soir (ex. Le
  // Caire en mini-bus, pick-up 23:35 la veille pour un départ très matinal)
  // — voir pickup_veille dans types.ts.
  const [pickupVeilleDrafts, setPickupVeilleDrafts] = useState<Record<string, boolean>>({});
  // Pick-ups déjà confirmés rouverts en édition (voir "Modifier l'heure" plus
  // bas) — mêmes pickupDrafts/pickupVeilleDrafts que pour une première
  // saisie, juste préremplis avec la valeur actuelle à l'ouverture.
  const [pickupEditingIds, setPickupEditingIds] = useState<Set<string>>(new Set());
  const [chambreDrafts, setChambreDrafts] = useState<Record<string, string>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [rdvModalClientId, setRdvModalClientId] = useState<string | null>(null);
  // Synchronisation depuis un prop externe (clic "RDV paiement planifié"
  // dans le calendrier) — comparaison au rendu plutôt qu'un useEffect, pour
  // ne déclencher qu'une fois par nouvelle valeur sans cascade de rendus.
  const [lastConsumedRdvId, setLastConsumedRdvId] = useState<string | null | undefined>(undefined);
  if (initialRdvModalClientId && initialRdvModalClientId !== lastConsumedRdvId) {
    setLastConsumedRdvId(initialRdvModalClientId);
    setRdvModalClientId(initialRdvModalClientId);
  }
  const [rdvKanbanView, setRdvKanbanView] = useState<string>("demain");
  const [billetsMonthFilter, setBilletsMonthFilter] = useState<string>("a_venir");
  const [selectedBilletId, setSelectedBilletId] = useState<string | null>(null);
  const [selectedActiviteEnAttenteId, setSelectedActiviteEnAttenteId] = useState<string | null>(null);
  // Retour depuis "Voir l'activité" (ouverte dans Réservations) — même
  // pattern de synchronisation que lastConsumedRdvId ci-dessus.
  const [lastConsumedBilletId, setLastConsumedBilletId] = useState<string | null | undefined>(undefined);
  if (initialBilletId && initialBilletId !== lastConsumedBilletId) {
    setLastConsumedBilletId(initialBilletId);
    setSelectedBilletId(initialBilletId);
  }
  const toggleExpand = (key: string) => setExpanded((e) => ({ ...e, [key]: !e[key] }));
  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((k) => (k === key ? null : k)), 1500);
    } catch {
      // clipboard indisponible, ignorer
    }
  };
  const askPickup = (r: Reservation) => {
    if (!window.confirm("Pick up manquant, voulez-vous ajouter un pick up ?")) return;
    const val = window.prompt("Pick-up réel (heure égyptienne / lieu) :", "");
    if (val && val.trim()) onUpdateReservation(r.id, { pickup_reel: val.trim() });
  };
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
  const now = new Date();
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const todayStr = localDateStr(today);
  const tomorrowStr = addDays(todayStr, 1);
  const pastDeadline = now.getHours() >= 18;

  const rdvRows = clients
    .filter(
      (c) =>
        c.statut === "Client confirmé" &&
        !c.solde_activite_id &&
        !c.solde_paye &&
        (c.solde_rdv_heure || c.solde_rdv_lieu)
    )
    .sort((a, b) => (a.solde_date || "").localeCompare(b.solde_date || ""));

  // RDV paiement dont la date est déjà passée sans être marqué payé — sans
  // cette liste, un rendez-vous manqué disparaissait silencieusement (ni
  // "aujourd'hui", ni "à venir"), invisible pour toute l'équipe tant que
  // personne n'ouvrait le dossier client à la main.
  const rdvEnRetardRows = rdvRows.filter((c) => (c.solde_date || "") < todayStr);

  // RDV paiement à l'hôtel prévu aujourd'hui : à envoyer le matin même —
  // rappel horaire au client, et hôtel + heure + montant à la personne
  // assignée (Bodé ou Sylvie) qui récupère le règlement.
  const rdvTodayRows = rdvRows.filter((c) => c.solde_date === todayStr);

  // Kanban "à venir" : une vue Demain, une vue 7 prochains jours, puis une
  // vue par mois (calculée à partir des RDV réellement programmés, pas
  // tous les mois du calendrier) — colonnes par jour dans chaque vue.
  const rdvUpcomingRows = rdvRows.filter((c) => (c.solde_date || "") > todayStr);
  const rdvMonthKeys = Array.from(
    new Set(rdvUpcomingRows.map((c) => (c.solde_date || "").slice(0, 7)).filter(Boolean))
  ).sort();
  const rdvKanbanViews = [
    { key: "demain", label: "Demain" },
    { key: "7jours", label: "7 prochains jours" },
    ...rdvMonthKeys.map((ym) => ({ key: ym, label: fmtMonthLabel(ym) })),
  ];
  const in7DaysStr = addDays(todayStr, 7);
  const rdvKanbanRows = rdvUpcomingRows.filter((c) => {
    const d = c.solde_date || "";
    if (rdvKanbanView === "demain") return d === tomorrowStr;
    if (rdvKanbanView === "7jours") return d > todayStr && d <= in7DaysStr;
    return d.slice(0, 7) === rdvKanbanView;
  });
  const rdvKanbanDays = Array.from(
    new Set(rdvKanbanRows.map((c) => c.solde_date as string))
  ).sort();

  // Une fois "Envoyé" coché, le client sort de la liste "à envoyer" — sinon
  // il y restait pour toujours (coché mais jamais retiré), ce qui donnait
  // l'impression que ça ne menait nulle part.
  const auRevoirRows = clients
    .filter((c) => c.statut === "Client confirmé" && c.date_fin && !c.au_revoir_envoye)
    .map((c) => ({ c, dateCible: addDays(c.date_fin as string, 1) }))
    .filter((x) => x.dateCible <= todayStr)
    .sort((a, b) => a.dateCible.localeCompare(b.dateCible));

  // "Récemment" se base sur la date RÉELLE où l'employée a coché "Envoyé"
  // (au_revoir_envoye_le), pas sur la date cible théorique — sinon un
  // message envoyé en retard (coché aujourd'hui, dû il y a 6 jours)
  // disparaîtrait immédiatement au lieu d'apparaître comme envoyé aujourd'hui.
  const auRevoirEnvoyesRecemment = clients
    .filter((c) => c.au_revoir_envoye && c.au_revoir_envoye_le)
    .filter((c) => daysBetween(todayStr, c.au_revoir_envoye_le as string) <= 3)
    .sort((a, b) => (b.au_revoir_envoye_le as string).localeCompare(a.au_revoir_envoye_le as string));

  // Même règle de base (statut + proximité du séjour + activité à venir)
  // que le rappel personnel (PersonalNudgeAlert) — voir estDossierNonVerifie
  // dans lib/resa.ts. On lui passe un Set vide pour ne garder QUE cette
  // partie (statut/date/activité à venir) : le "jamais vérifié" est ensuite
  // recalculé ci-dessous — un dossier modifié depuis sa dernière
  // vérification redevient "à vérifier" même s'il a déjà été signé une fois
  // (demande de Mélanie, 2026-10-13). La checklist générale cochée à côté
  // (voir VerifDossierDrawer) bloque désormais la signature tant qu'il
  // manque une case — revirement du 2026-10-29 : signer avec des cases
  // vides effaçait ce qui avait déjà été vérifié pour rien (ex. il ne
  // manque que la pointure, en attente de réponse du client).
  const verifsEligibles = clients.filter((c) => estDossierNonVerifie(c, new Set(), reservations));
  const verifsRows = verifsEligibles
    .filter((c) => !dossiersVerifiesMaintenant.has(c.id))
    .map((c) => {
      const dernierChangement = dernierChangementDossier(c, reservations, remboursements, paiementsEtapes);
      const mesVerifs = verifications.filter((v) => v.client_id === c.id).sort((a, b) => b.created_at.localeCompare(a.created_at));
      const derniereVerif = mesVerifs[0] || null;
      const dejaVerifieEtAJour = !!derniereVerif && derniereVerif.created_at >= dernierChangement;
      if (dejaVerifieEtAJour) return null;
      return { client: c };
    })
    .filter((x): x is { client: Client } => !!x)
    // Par urgence réelle — la prochaine activité à venir du client — plutôt
    // que par date d'arrivée du séjour, qui peut être passée depuis
    // longtemps sur un séjour long (demande de Mélanie, 2026-10-19).
    .sort(
      (a, b) =>
        (prochaineActiviteDate(a.client.id, reservations) || "").localeCompare(
          prochaineActiviteDate(b.client.id, reservations) || ""
        )
    );
  // Recherche par nom — même pattern que pickupSearch/appelQuery juste au
  // dessus (demande de Mélanie, 2026-10-29).
  const verifSearchNorm = deaccent(verifSearch.trim().toLowerCase());
  const verifsRowsFiltered = verifSearchNorm
    ? verifsRows.filter(({ client: c }) => deaccent((c.nom || "").toLowerCase()).includes(verifSearchNorm))
    : verifsRows;
  // Regroupe visuellement par urgence réelle (même date que le tri
  // ci-dessus) pour que "tous les clients avec une activité demain" se
  // voie d'un coup d'œil plutôt que de se deviner dans une liste plate —
  // demande de Mélanie, 2026-10-29.
  const apresDemainStr = addDays(todayStr, 2);
  const verifUrgenceLabel = (dateStr: string | null) => {
    if (!dateStr) return "Pas d'activité à venir";
    if (dateStr === todayStr) return "Aujourd'hui";
    if (dateStr === tomorrowStr) return "Demain";
    if (dateStr === apresDemainStr) return "Après-demain";
    return fmtDateLong(dateStr);
  };
  const verifsGroupes = (() => {
    const groupes: { label: string; rows: typeof verifsRowsFiltered }[] = [];
    verifsRowsFiltered.forEach((row) => {
      const label = verifUrgenceLabel(prochaineActiviteDate(row.client.id, reservations));
      const dernier = groupes[groupes.length - 1];
      if (dernier && dernier.label === label) dernier.rows.push(row);
      else groupes.push({ label, rows: [row] });
    });
    return groupes;
  })();

  const monPrenom = profiles.find((p) => p.id === currentUserId)?.prenom || "";

  const validerVerification = async (c: Client) => {
    setDossiersVerifiesMaintenant((prev) => new Set(prev).add(c.id));
    // Signature = dossier entièrement coché (bouton désactivé sinon, côté
    // liste et côté panneau) — on repart donc à zéro pour la prochaine
    // vérification, qu'on arrive ici depuis le raccourci de la liste ou
    // depuis VerifDossierDrawer (demande de Mélanie, 2026-10-29).
    await supabase.from("dossier_checklist_coches").delete().eq("client_id", c.id);
    const { error } = await supabase.from("verifications").insert({
      client_id: c.id,
      nom: monPrenom,
      date: todayStr,
      verifie_par_id: currentUserId,
    });
    if (error) {
      // Échec silencieux mais visible : la carte réapparaît au prochain
      // rafraîchissement automatique (verifications n'a pas été écrit).
      setDossiersVerifiesMaintenant((prev) => {
        const next = new Set(prev);
        next.delete(c.id);
        return next;
      });
    }
  };

  const auRevoirUpcomingRows = clients
    .filter((c) => c.statut === "Client confirmé" && c.date_fin && !c.au_revoir_envoye)
    .map((c) => ({ c, dateCible: addDays(c.date_fin as string, 1) }))
    .filter((x) => x.dateCible > todayStr)
    .sort((a, b) => a.dateCible.localeCompare(b.dateCible));

  const avisRows = clients
    .filter((c) => c.statut === "Client confirmé" && c.date_fin && !c.avis_envoye)
    .map((c) => ({ c, dateCible: addDays(c.date_fin as string, 7) }))
    .filter((x) => x.dateCible <= todayStr)
    .sort((a, b) => a.dateCible.localeCompare(b.dateCible));

  const avisEnvoyesRecemment = clients
    .filter((c) => c.avis_envoye && c.avis_envoye_le)
    .filter((c) => daysBetween(todayStr, c.avis_envoye_le as string) <= 3)
    .sort((a, b) => (b.avis_envoye_le as string).localeCompare(a.avis_envoye_le as string));

  // Horodate le passage à "À ne pas demander" (et l'efface si on revient sur
  // un autre statut) pour alimenter la catégorie "récemment" ci-dessous —
  // sans ça impossible de distinguer un "À ne pas demander" d'hier de celui
  // de trois mois.
  const avisStatutPatch = (v: Client["avis_statut"]) => ({
    avis_statut: v,
    avis_ne_pas_demander_le: v === "À ne pas demander" ? todayStr : null,
  });

  const avisNePasDemanderRecemment = clients
    .filter((c) => c.avis_statut === "À ne pas demander" && c.avis_ne_pas_demander_le)
    .filter((c) => daysBetween(todayStr, c.avis_ne_pas_demander_le as string) <= 3)
    .sort((a, b) => (b.avis_ne_pas_demander_le as string).localeCompare(a.avis_ne_pas_demander_le as string));

  const avisUpcomingRows = clients
    .filter((c) => c.statut === "Client confirmé" && c.date_fin && !c.avis_envoye)
    .map((c) => ({ c, dateCible: addDays(c.date_fin as string, 7) }))
    .filter((x) => x.dateCible > todayStr)
    .sort((a, b) => a.dateCible.localeCompare(b.dateCible));

  const remboursementsEnAttente = remboursements
    .filter((r) => r.statut !== "Effectué")
    .sort((a, b) => (a.date_probleme || "").localeCompare(b.date_probleme || ""));
  const totalARembourser = remboursementsEnAttente.reduce((s, r) => s + (Number(r.montant) || 0), 0);

  // Dossiers où le dernier mot revient au client (pas de réponse équipe
  // depuis) depuis plus de 48h — croise kommo_last_client_message_at et
  // kommo_last_team_reply_at (voir kommoExtraction.ts / route.ts message).
  // attente_ack_at permet un "acquittement" manuel (nettoyage du tableau,
  // demande de Mélanie 2026-09-19) sans toucher kommo_last_team_reply_at —
  // ce dernier sert aussi à afficher "dernier contact" ailleurs (fiche
  // prospect), on ne veut pas laisser croire que l'équipe a répondu.
  const attente48hRows = clients
    .filter((c) => c.kommo_last_client_message_at)
    .filter(
      (c) =>
        !c.kommo_last_team_reply_at ||
        (c.kommo_last_client_message_at as string) > c.kommo_last_team_reply_at
    )
    .map((c) => {
      const reference =
        c.attente_ack_at && c.attente_ack_at > (c.kommo_last_client_message_at as string)
          ? c.attente_ack_at
          : (c.kommo_last_client_message_at as string);
      return { c, heures: (now.getTime() - Date.parse(reference)) / 3600000 };
    })
    .filter((x) => x.heures >= 48)
    .sort((a, b) => b.heures - a.heures);

  // "Effectués" se trie par semaine puis par mois — date de référence : le
  // jour où l'argent est réellement parti, sinon la date du problème.
  const remboursementDateRef = (r: Remboursement) => r.date_remboursement || r.date_probleme || "";
  const remboursementWeekStart = (dateStr: string) => {
    const d = new Date(dateStr + "T00:00:00");
    const offset = (d.getDay() + 6) % 7;
    d.setDate(d.getDate() - offset);
    return localDateStr(d);
  };
  const remboursementsEffectuesParMoisSemaine = (() => {
    const withDate = remboursements
      .filter((r) => r.statut === "Effectué" && remboursementDateRef(r))
      .sort((a, b) => remboursementDateRef(b).localeCompare(remboursementDateRef(a)));
    const parMois = new Map<string, Map<string, Remboursement[]>>();
    withDate.forEach((r) => {
      const date = remboursementDateRef(r);
      const moisKey = date.slice(0, 7);
      const semaineKey = remboursementWeekStart(date);
      if (!parMois.has(moisKey)) parMois.set(moisKey, new Map());
      const parSemaine = parMois.get(moisKey)!;
      parSemaine.set(semaineKey, [...(parSemaine.get(semaineKey) || []), r]);
    });
    return Array.from(parMois.entries()).map(([mois, semaines]) => ({
      mois,
      semaines: Array.from(semaines.entries()).sort((a, b) => b[0].localeCompare(a[0])),
    }));
  })();
  const remboursementsSansDate = remboursements.filter(
    (r) => r.statut === "Effectué" && !remboursementDateRef(r)
  );

  const billetsAllRows = reservations
    // Une activité annulée après coup gardait billet_requis à true et
    // continuait d'apparaître ici indéfiniment — Hossam pouvait agir sur un
    // billet qui n'a plus lieu d'être acheté. Un prospect non confirmé n'a
    // jamais de vrai billet à acheter (incident vécu, 2026-10-19).
    .filter(
      (r) =>
        r.statut_resa !== "Annulée" &&
        billetRequisEffectif(r) &&
        (!r.billet_date || r.billet_date >= todayStr) &&
        clients.find((c) => c.id === r.client_id)?.statut === "Client confirmé"
    )
    .sort((a, b) => (a.billet_date || "").localeCompare(b.billet_date || ""));
  const billetsMonthKeys = Array.from(
    new Set(billetsAllRows.map((r) => (r.billet_date || "").slice(0, 7)).filter(Boolean))
  ).sort();
  const billetsRows =
    billetsMonthFilter === "a_venir"
      ? billetsAllRows
      : billetsMonthFilter === "en_attente"
        ? billetsAllRows.filter((r) => billetAttenteBadge(r.billet_etape))
        : billetsAllRows.filter((r) => (r.billet_date || "").slice(0, 7) === billetsMonthFilter);

  const activitesEnAttenteRows = reservations
    .filter((r) => r.statut_resa === "Brouillon")
    .sort((a, b) => (a.date_debut || "").localeCompare(b.date_debut || ""));

  // Personne assignée à un appel : déduite du planning équipe (qui travaille
  // à cette date, à cette heure), pas une saisie manuelle — plusieurs noms
  // possibles si plusieurs personnes sont en poste au même moment.
  const personneAssigneeAppel = (date: string | null, heure: string) =>
    profilesOnShiftAt(profiles, planningShifts, date, heure).map(profileName).join(" / ");

  const appelsRows = clients
    .filter((c) => c.prochain_appel_date)
    .sort((a, b) => (a.prochain_appel_date || "").localeCompare(b.prochain_appel_date || ""));

  const appelsDueRows = appelsRows.filter((c) => (c.prochain_appel_date || "") <= todayStr);
  const appelsUpcomingRows = appelsRows.filter((c) => (c.prochain_appel_date || "") > todayStr);

  // Règle métier : le pick-up réel n'est jamais communiqué au client avant
  // J-1, et doit toujours être confirmé avant 18h la veille — jamais plus
  // tôt, jamais plus tard. Idem pour demander le numéro de chambre.
  const pickupsJ1 = reservations
    .filter((r) => r.date_debut === tomorrowStr && r.statut_resa !== "Annulée")
    .map((r) => ({ r, client: clients.find((c) => c.id === r.client_id) }))
    .filter((x): x is { r: Reservation; client: Client } => !!x.client)
    // Un prospect (pas "Client confirmé") n'a jamais de vrai pick-up à
    // organiser — exclu de cette file opérationnelle J-1 (incident vécu,
    // 2026-10-19 : demande explicite de Mélanie, "jamais au grand jamais").
    .filter(({ client }) => client.statut === "Client confirmé")
    .sort((a, b) => (a.r.moment || "").localeCompare(b.r.moment || ""));
  // Trié entre manquants et déjà renseignés — pour s'y retrouver quand il y
  // a 50 pick-ups dans la journée. Un pick-up marqué "non requis" (guide qui
  // contacte le client directement, transfert aéroport avec chauffeur déjà
  // prévu...) ne relance jamais pickup_reel — il sort des deux listes et vit
  // à part, sinon il restait "manquant" indéfiniment.
  const pickupsJ1NonRequis = pickupsJ1.filter(({ r }) => r.pickup_non_requis);
  const pickupsJ1MissingAll = pickupsJ1.filter(({ r }) => !r.pickup_reel && !r.pickup_non_requis);
  const pickupsJ1DoneAll = pickupsJ1.filter(({ r }) => r.pickup_reel && !r.pickup_non_requis);
  const pickupSearchNorm = deaccent(pickupSearch.trim().toLowerCase());
  const filterByPickupSearch = <T extends { client: Client }>(rows: T[]) =>
    pickupSearchNorm
      ? rows.filter(({ client }) => deaccent((client.nom || "").toLowerCase()).includes(pickupSearchNorm))
      : rows;
  const pickupsJ1Missing = filterByPickupSearch(pickupsJ1MissingAll);
  const pickupsJ1Done = filterByPickupSearch(pickupsJ1DoneAll);

  // Le numéro de chambre se demande à J-1 de la toute première activité du
  // client (pas de son arrivée à l'hôtel) — donc calculé depuis la date la
  // plus proche parmi ses réservations, pas depuis client.date_debut. Helper
  // partagé avec le badge du tableau de bord (DashboardView.tsx), qui s'en
  // servait pas et divergeait (badge non-vide, liste ici vide).
  const firstActivityDateByClient = firstActivityDateMap(reservations);
  const roomsJ1 = clients.filter(
    (c) =>
      c.statut === "Client confirmé" &&
      !c.chambre &&
      !clientEstAirbnb(c) &&
      firstActivityDateByClient.get(c.id) === tomorrowStr
  );

  // Un client sans numéro de chambre à J-1 doit être signalé automatiquement
  // dans "infos manquantes" — pas besoin de le cocher à la main en plus de
  // le voir dans cette liste.
  useEffect(() => {
    if (sub !== "j1") return;
    roomsJ1.forEach((c) => {
      if (!c.chambre && !c.infos_manquantes.includes("Room number")) {
        onUpdateClient(c.id, { infos_manquantes: [...c.infos_manquantes, "Room number"] });
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sub, clients, tomorrowStr]);

  // Charge en une fois les cases déjà cochées pour tous les dossiers de la
  // liste "à vérifier" — alimente le badge "en attente (X/Y)" de chaque
  // ligne (voir verifsRowsFiltered plus haut).
  const verifClientIdsKey = verifsRows.map((r) => r.client.id).join(",");
  useEffect(() => {
    if (sub !== "verifs" || !verifClientIdsKey) {
      setVerifCoches({});
      return;
    }
    let cancelled = false;
    supabase
      .from("dossier_checklist_coches")
      .select("client_id, item_code, updated_at")
      .in("client_id", verifClientIdsKey.split(","))
      .then(({ data }) => {
        if (cancelled) return;
        const rows = data || [];
        // Même logique que VerifDossierDrawer (staleChecklistCodes) : une
        // coche périmée ne doit pas compter dans le badge "en attente
        // (X/Y)" — pas besoin de la supprimer ici, le panneau s'en charge
        // dès qu'on ouvre le dossier concerné.
        const byClient: Record<string, typeof rows> = {};
        rows.forEach((row) => {
          if (!byClient[row.client_id]) byClient[row.client_id] = [];
          byClient[row.client_id].push(row);
        });
        const map: Record<string, Set<string>> = {};
        Object.entries(byClient).forEach(([clientId, clientRows]) => {
          const perimes = new Set(
            staleChecklistCodes(clientRows, {
              reservations: reservations.filter((r) => r.client_id === clientId),
              paiementsEtapes: paiementsEtapes.filter((e) => e.client_id === clientId),
              remboursements: remboursements.filter((r) => r.client_id === clientId),
            })
          );
          map[clientId] = new Set(
            clientRows.filter((r) => !perimes.has(r.item_code)).map((r) => r.item_code)
          );
        });
        setVerifCoches(map);
      });
    return () => {
      cancelled = true;
    };
    // verifDrawerClientId dans les deps : simple déclencheur pour
    // rafraîchir le badge après une session de coches dans le panneau
    // (ouverture puis fermeture), pas une vraie dépendance de la requête.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sub, verifClientIdsKey, verifDrawerClientId]);

  return (
    <div className="mx-auto max-w-4xl space-y-4 p-6">
      {sub === "demandes_site" && onCreerDossierDepuisDemande && onMarquerDemandeStatut && (
        <DemandesSiteView
          demandes={demandes}
          onCreerDossier={onCreerDossierDepuisDemande}
          onMarquerStatut={onMarquerDemandeStatut}
        />
      )}

      {sub === "hotels_a_valider" && <HotelsAValiderView />}

      {sub === "messagerie" && <MessagerieView />}

      {sub === "j1" && (
        <div className="space-y-6">
          <div>
            <h3 className="font-heading mb-2 text-sm font-semibold text-[#171717]">
              Pick-ups manquants pour demain ({fmtDate(tomorrowStr)})
            </h3>
            {pickupsJ1MissingAll.length > 0 && (
              <input
                type="text"
                value={pickupSearch}
                onChange={(e) => setPickupSearch(e.target.value)}
                placeholder="Rechercher un client…"
                className="mb-3 w-full rounded-[8px] border border-[#eaeaea] bg-white px-3 py-2 text-sm"
              />
            )}
            {pickupsJ1Missing.length === 0 ? (
              <div className="text-sm text-neutral-400">
                {pickupsJ1.length === 0
                  ? "Aucune activité prévue demain."
                  : pickupsJ1MissingAll.length === 0
                    ? "Tous les pick-ups sont renseignés ✓"
                    : "Aucun résultat pour cette recherche."}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {pickupsJ1Missing.map(({ r, client }) => {
                  const urgent = pastDeadline;
                  const clientReservations = reservations.filter((rr) => rr.client_id === client.id);
                  const clientEtapes = paiementsEtapes.filter((e) => e.client_id === client.id);
                  const clientPrevus = paiementsPrevus.filter((p) => p.client_id === client.id);
                  const total = resaTotalMontant(r, client, resaOptions[r.id] || [], resaTarifs[r.id] || []);
                  const badge = paiementBadge(client, r, clientReservations, resaOptions, resaTarifs, clientEtapes);
                  const paiementWarning = activitePaiementWarning(
                    client,
                    r,
                    clientReservations,
                    resaOptions,
                    resaTarifs,
                    clientEtapes,
                    clientPrevus
                  );
                  const acompteWarning = acompteWaitingWarning(client, r, clientReservations, resaOptions, resaTarifs);
                  const teamMsg = pickupMissingTeamMessage(r, client);
                  return (
                    <div
                      key={r.id}
                      className={`rounded-md border p-3 ${
                        urgent ? "border-red-400 bg-red-50" : "border-[#f5a623]/40 bg-[#f5a623]/5"
                      }`}
                    >
                      <div className="mb-1.5 flex items-center gap-2 text-xs">
                        <button
                          onClick={() => onOpenClient(client.id)}
                          className="text-sm font-semibold text-[#171717] hover:underline"
                        >
                          {client.nom || "Sans nom"}
                        </button>
                        {urgent && (
                          <span className="rounded-full bg-red-600 px-2 py-0.5 text-[11px] font-medium text-white">
                            En retard — 18h dépassé
                          </span>
                        )}
                      </div>
                      <PickupActivityCard
                        r={r}
                        client={client}
                        total={total}
                        badge={badge}
                        paiementWarning={paiementWarning}
                        acompteWarning={acompteWarning}
                        onAskPickup={askPickup}
                      />
                      <div className="mt-2 flex flex-col gap-2">
                        <input
                          type="text"
                          placeholder="Pick-up réel (heure égyptienne / lieu)"
                          value={pickupDrafts[r.id] ?? ""}
                          onChange={(e) => setPickupDrafts((d) => ({ ...d, [r.id]: e.target.value }))}
                          className="input text-xs"
                        />
                        <label className="flex items-center gap-1 text-xs text-neutral-500">
                          <input
                            type="checkbox"
                            checked={pickupVeilleDrafts[r.id] ?? false}
                            onChange={(e) =>
                              setPickupVeilleDrafts((d) => ({ ...d, [r.id]: e.target.checked }))
                            }
                          />
                          Pick-up la veille au soir
                        </label>
                        <button
                          onClick={() => {
                            const val = (pickupDrafts[r.id] || "").trim();
                            if (!val) return;
                            onUpdateReservation(r.id, {
                              pickup_reel: val,
                              pickup_veille: pickupVeilleDrafts[r.id] ?? false,
                            });
                            setPickupDrafts((d) => ({ ...d, [r.id]: "" }));
                            setPickupVeilleDrafts((d) => ({ ...d, [r.id]: false }));
                          }}
                          className="rounded-md bg-[#171717] px-2.5 py-1.5 text-xs font-medium text-white hover:opacity-90"
                        >
                          Confirmer
                        </button>
                        <button
                          onClick={() => copyText("pickup-missing-" + r.id, teamMsg)}
                          className="rounded-md border border-red-600 px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50"
                        >
                          {copiedKey === "pickup-missing-" + r.id
                            ? "Copié ✓"
                            : "Rappel pick-up manquant"}
                        </button>
                        <button
                          onClick={() => onUpdateReservation(r.id, { pickup_non_requis: true })}
                          className="rounded-md border border-neutral-300 px-2.5 py-1.5 text-xs font-medium text-neutral-500 hover:border-[#171717] hover:text-[#171717]"
                        >
                          Pas de pick-up à envoyer (guide/chauffeur direct)
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {pickupsJ1NonRequis.length > 0 && (
            <div className="mb-6">
              <button
                onClick={() => setPickupsNonRequisOuvert((v) => !v)}
                className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-neutral-500 hover:text-[#171717]"
              >
                {pickupsNonRequisOuvert ? "▾" : "▸"} Pas de pick-up à envoyer ({pickupsJ1NonRequis.length})
              </button>
              {pickupsNonRequisOuvert && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {pickupsJ1NonRequis.map(({ r, client }) => (
                    <div key={r.id} className="rounded-md border border-neutral-200 bg-white p-3 text-xs">
                      <button
                        onClick={() => onOpenClient(client.id)}
                        className="mb-1 block font-semibold text-[#171717] hover:underline"
                      >
                        {client.nom || "Sans nom"}
                      </button>
                      <p className="mb-2 text-neutral-500">{r.nom_activite || "Activité"}</p>
                      <button
                        onClick={() => onUpdateReservation(r.id, { pickup_non_requis: false })}
                        className="text-[11px] font-medium text-neutral-500 underline hover:text-[#171717]"
                      >
                        Annuler — remettre dans les pick-ups
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {pickupsJ1Done.length > 0 && (
            <div>
              <h3 className="font-heading mb-2 text-sm font-semibold text-[#171717]">
                Pick-ups confirmés pour demain
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {pickupsJ1Done.map(({ r, client }) => {
                  const clientReservations = reservations.filter((rr) => rr.client_id === client.id);
                  const clientEtapes = paiementsEtapes.filter((e) => e.client_id === client.id);
                  const clientPrevus = paiementsPrevus.filter((p) => p.client_id === client.id);
                  const total = resaTotalMontant(r, client, resaOptions[r.id] || [], resaTarifs[r.id] || []);
                  const badge = paiementBadge(client, r, clientReservations, resaOptions, resaTarifs, clientEtapes);
                  const paiementWarning = activitePaiementWarning(
                    client,
                    r,
                    clientReservations,
                    resaOptions,
                    resaTarifs,
                    clientEtapes,
                    clientPrevus
                  );
                  const acompteWarning = acompteWaitingWarning(client, r, clientReservations, resaOptions, resaTarifs);
                  const montantRestant = soldeRestantFor(client);
                  const clientMsg = pickupClientMessage(
                    r,
                    client,
                    montantRestant,
                    catalogue,
                    resaOptions[r.id] || []
                  );
                  // Même repli par nom que pickupClientMessage (voir suivisFormat.ts) :
                  // sans ça, le bouton flyer restait invisible pour les réservations
                  // non reliées au catalogue (catalogue_item_id vide).
                  const catalogueItem = r.catalogue_item_id
                    ? catalogue.find((a) => a.id === r.catalogue_item_id)
                    : catalogue.find((a) => a.nom === r.nom_activite) || null;
                  return (
                    <div key={r.id} className="rounded-md border border-neutral-200 bg-white p-3">
                      <div className="mb-1.5 flex items-center gap-2 text-xs">
                        <button
                          onClick={() => onOpenClient(client.id)}
                          className="text-sm font-semibold text-[#171717] hover:underline"
                        >
                          {client.nom || "Sans nom"}
                        </button>
                        {pickupEditingIds.has(r.id) ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              autoFocus
                              value={pickupDrafts[r.id] ?? ""}
                              onChange={(e) => setPickupDrafts((d) => ({ ...d, [r.id]: e.target.value }))}
                              className="input w-28 text-[11px]"
                            />
                            <label className="flex items-center gap-1 text-[11px] text-neutral-500">
                              <input
                                type="checkbox"
                                checked={pickupVeilleDrafts[r.id] ?? false}
                                onChange={(e) =>
                                  setPickupVeilleDrafts((d) => ({ ...d, [r.id]: e.target.checked }))
                                }
                              />
                              la veille
                            </label>
                            <button
                              onClick={() => {
                                const val = (pickupDrafts[r.id] || "").trim();
                                if (!val) return;
                                getCurrentUserNom(supabase).then((parNom) => {
                                  onUpdateReservation(r.id, {
                                    pickup_reel: val,
                                    pickup_veille: pickupVeilleDrafts[r.id] ?? false,
                                    pickup_reel_precedent: r.pickup_reel,
                                    pickup_modifie_le: new Date().toISOString(),
                                    pickup_modifie_par_nom: parNom,
                                  });
                                });
                                setPickupEditingIds((s) => {
                                  const next = new Set(s);
                                  next.delete(r.id);
                                  return next;
                                });
                              }}
                              className="rounded-md bg-[#171717] px-2 py-1 text-[11px] font-medium text-white"
                            >
                              Enregistrer
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() => {
                              setPickupDrafts((d) => ({ ...d, [r.id]: r.pickup_reel }));
                              setPickupVeilleDrafts((d) => ({ ...d, [r.id]: r.pickup_veille }));
                              setPickupEditingIds((s) => new Set(s).add(r.id));
                            }}
                            className="rounded-full bg-[#171717]/10 px-2 py-0.5 text-[11px] text-[#171717] hover:bg-[#171717]/20"
                            title="Modifier l'heure"
                          >
                            Pick-up {r.pickup_reel}
                            {r.pickup_veille ? " (la veille)" : ""} ✎
                          </button>
                        )}
                      </div>
                      {r.pickup_modifie_le && (
                        <p className="mb-1.5 text-[10px] text-neutral-400">
                          modifié : {r.pickup_reel_precedent} → {r.pickup_reel}
                        </p>
                      )}
                      <PickupActivityCard
                        r={r}
                        client={client}
                        total={total}
                        badge={badge}
                        paiementWarning={paiementWarning}
                        acompteWarning={acompteWarning}
                        onAskPickup={askPickup}
                      />
                      <button
                        onClick={() => {
                          copyText("pickup-client-" + r.id, clientMsg);
                          // Trace ce qui vient d'être communiqué au client
                          // (montant à payer, pas le prix de cette seule
                          // activité) — voir MontantCommuniqueAlertModal.
                          // Même formule que le bloc équipe Égypte
                          // (activitePaiementWarning, déjà calculé ci-dessus
                          // en paiementWarning) pour ne jamais comparer deux
                          // montants calculés différemment.
                          if (paiementWarning && paiementWarning.devise === "€") {
                            getCurrentUserNom(supabase).then((parNom) => {
                              onUpdateClient(client.id, {
                                montant_communique_montant: paiementWarning.amount,
                                montant_communique_le: new Date().toISOString(),
                                montant_communique_par_nom: parNom,
                                montant_communique_activite_id: r.id,
                                montant_communique_activite_nom: cleanActivityTitle(r.nom_activite) || "",
                              });
                            });
                          }
                        }}
                        className="mt-2 w-full rounded-md bg-[#171717] px-2.5 py-1.5 text-xs font-medium text-white hover:opacity-90"
                      >
                        {copiedKey === "pickup-client-" + r.id ? "Copié ✓" : "Copier message client"}
                      </button>
                      {catalogueItem?.flyer_pickup_path && (
                        <FlyerPickupDownloadLink
                          path={catalogueItem.flyer_pickup_path}
                          fileName={`flyer-pickup-${r.nom_activite || "activite"}`}
                          className="mt-2 w-full rounded-md border border-[#171717]/20 px-2.5 py-1.5 text-xs font-medium text-[#171717] hover:bg-[#fafafa]"
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

        </div>
      )}

      {sub === "chambres" && (
        <div className="space-y-6">
          <div className="rounded-md border border-[#0F5C56]/30 bg-[#0F5C56]/5 p-3 text-xs text-[#666666]">
            Règle : le numéro de chambre se demande à J-1 de la première activité du client.
          </div>

          <div>
            <h3 className="font-heading mb-2 text-sm font-semibold text-[#171717]">
              Numéros de chambre à demander
            </h3>
            {roomsJ1.length === 0 && (
              <div className="text-sm text-neutral-400">Aucun numéro de chambre manquant.</div>
            )}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {roomsJ1.map((c) => {
                const urgent = pastDeadline;
                return (
                  <div
                    key={c.id}
                    className={`overflow-hidden rounded-lg border bg-white p-3 text-sm shadow-sm ${
                      urgent ? "border-[#0F5C56]" : "border-neutral-200"
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        onClick={() => onOpenClient(c.id)}
                        className="font-heading text-sm font-semibold text-[#171717] hover:underline"
                      >
                        {c.nom || "Sans nom"}
                      </button>
                      <span className="rounded-full bg-[#0F5C56]/10 px-1.5 py-0.5 text-[11px] text-[#0F5C56]">
                        {c.hotel || "Hôtel ?"}
                      </span>
                      {urgent && (
                        <span className="rounded-full bg-[#0F5C56] px-1.5 py-0.5 text-[11px] font-medium text-white">
                          En retard — 18h dépassé
                        </span>
                      )}
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <input
                        type="text"
                        placeholder="N° de chambre"
                        value={chambreDrafts[c.id] ?? ""}
                        onChange={(e) => setChambreDrafts((d) => ({ ...d, [c.id]: e.target.value }))}
                        className="input w-28 text-xs"
                      />
                      <button
                        onClick={() => {
                          const val = (chambreDrafts[c.id] || "").trim();
                          if (!val) return;
                          onUpdateClient(c.id, { chambre: val });
                          setChambreDrafts((d) => ({ ...d, [c.id]: "" }));
                        }}
                        className="rounded-md bg-[#171717] px-2.5 py-1 text-xs font-medium text-white hover:opacity-90"
                      >
                        Confirmer
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {sub === "rdv" && (
        <div className="space-y-6">
          {rdvModalClientId &&
            (() => {
              const c = clients.find((cl) => cl.id === rdvModalClientId);
              if (!c) return null;
              return (
                <RdvPaiementModal
                  c={c}
                  montant={soldeRestantFor(c)}
                  clientHotels={clientHotels[c.id] || []}
                  copiedKey={copiedKey}
                  onCopy={copyText}
                  onOpenClient={onOpenClient}
                  onClose={() => setRdvModalClientId(null)}
                />
              );
            })()}

          {rdvEnRetardRows.length > 0 && (
            <div>
              <h3 className="font-heading mb-2 text-sm font-semibold text-red-700">
                ⚠ RDV paiement en retard — non encaissé
              </h3>
              <div className="space-y-3">
                {rdvEnRetardRows.map((c) => {
                  const montant = soldeRestantFor(c);
                  return (
                    <div
                      key={c.id}
                      onClick={() => setRdvModalClientId(c.id)}
                      className="cursor-pointer rounded-md border border-red-600 bg-red-50 p-3 text-sm"
                    >
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="text-red-700">
                          {fmtDate(c.solde_date as string)} à {c.solde_rdv_heure || "heure ?"}
                        </span>
                        <span>
                          <ClientNameLink nom={c.nom} onClick={() => onOpenClient(c.id)} /> —{" "}
                          {hotelDuRdv(clientHotels[c.id] || [], c) || "Hôtel ?"}
                        </span>
                        <span className="rounded-full bg-white px-2 py-0.5 text-xs text-[#171717]">
                          👤 {c.solde_assigne_a || "Non assigné"}
                        </span>
                        <span className="rounded-full bg-white px-2 py-0.5 text-xs text-[#171717]">
                          {libelleModeRdvCourt(c.solde_mode) || "—"}
                        </span>
                        <span className="font-medium text-red-700">
                          {euros(montantAEncaisser(montant, c.solde_mode))} €
                        </span>
                        {estPaiementCb(c.solde_mode) && (
                          <span className="rounded-full bg-amber-400 px-2 py-0.5 text-xs font-bold text-[#171717]">
                            {BADGE_TERMINAL_CB}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {rdvTodayRows.length > 0 && (
            <div>
              <h3 className="font-heading mb-2 text-sm font-semibold text-[#171717]">
                RDV paiement aujourd&apos;hui — à envoyer ce matin
              </h3>
              <div className="space-y-3">
                {rdvTodayRows.map((c) => {
                  const montant = soldeRestantFor(c);
                  // Avec la carte, le montant annoncé au client comme à
                  // l'équipe est celui du terminal, frais compris.
                  const aEncaisser = montantAEncaisser(montant, c.solde_mode);
                  const clientMsg = `Bonjour ${c.nom || ""}, petit rappel pour aujourd'hui : rendez-vous à ${c.solde_rdv_heure || "l'heure convenue"} devant l'hôtel ${hotelDuRdv(clientHotels[c.id] || [], c) || "—"} (à l'extérieur) pour le règlement du solde de ${euros(aEncaisser)} €${estPaiementCb(c.solde_mode) ? ` (${euros(montant)} € + ${euros(fraisCb(montant))} € de frais carte)` : ""}. À tout à l'heure !`;
                  const teamMsg = `Payment appointment today — ${c.nom || "No name"} — Hotel ${hotelDuRdv(clientHotels[c.id] || [], c) || "—"} — ${c.solde_rdv_heure || "time ?"} — ${libelleModeRdvCourt(c.solde_mode) || "?"} — Amount to collect: ${euros(aEncaisser)} €${estPaiementCb(c.solde_mode) ? " — BRING THE CARD TERMINAL" : ""}`;
                  return (
                    <div
                      key={c.id}
                      onClick={() => setRdvModalClientId(c.id)}
                      className="cursor-pointer rounded-md border border-[#0070f3] bg-[#0070f3]/10 p-3 text-sm"
                    >
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="text-neutral-600">{c.solde_rdv_heure}</span>
                        <span>
                          <ClientNameLink nom={c.nom} onClick={() => onOpenClient(c.id)} /> —{" "}
                          {hotelDuRdv(clientHotels[c.id] || [], c) || "Hôtel ?"}
                        </span>
                        <span className="rounded-full bg-white px-2 py-0.5 text-xs text-[#171717]">
                          👤 {c.solde_assigne_a || "Non assigné"}
                        </span>
                        <span className="rounded-full bg-white px-2 py-0.5 text-xs text-[#171717]">
                          {libelleModeRdvCourt(c.solde_mode) || "—"}
                        </span>
                        <span className="font-medium text-[#171717]">
                          {euros(montantAEncaisser(montant, c.solde_mode))} €
                        </span>
                        {estPaiementCb(c.solde_mode) && (
                          <span className="rounded-full bg-amber-400 px-2 py-0.5 text-xs font-bold text-[#171717]">
                            {BADGE_TERMINAL_CB}
                          </span>
                        )}
                        <span className="flex-1" />
                      </div>
                      <div className="mt-2.5 flex flex-wrap gap-2">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            copyText("client-" + c.id, clientMsg);
                          }}
                          className="rounded-full bg-[#171717] px-3 py-1 text-xs font-medium text-white hover:opacity-90"
                        >
                          {copiedKey === "client-" + c.id ? "Copié ✓" : "Copier message client"}
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            copyText("team-" + c.id, teamMsg);
                          }}
                          className="rounded-full bg-[#666666] px-3 py-1 text-xs font-medium text-white hover:opacity-90"
                        >
                          {copiedKey === "team-" + c.id
                            ? "Copié ✓"
                            : `Copier message ${c.solde_assigne_a || "équipe"}`}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div>
            <h3 className="font-heading mb-2 text-sm font-semibold text-[#171717]">
              Rendez-vous de paiement à venir
            </h3>
            <div className="mb-3 flex flex-wrap gap-2">
              {rdvKanbanViews.map((v) => (
                <button
                  key={v.key}
                  onClick={() => setRdvKanbanView(v.key)}
                  className={`rounded-full border px-3 py-1.5 text-xs font-medium ${
                    rdvKanbanView === v.key
                      ? "border-[#171717] bg-[#171717] text-white"
                      : "border-neutral-300 bg-white text-neutral-600"
                  }`}
                >
                  {v.label}
                </button>
              ))}
            </div>
            {rdvKanbanDays.length === 0 ? (
              <div className="text-sm text-neutral-400">Aucun RDV paiement sur cette période.</div>
            ) : (
              <div className="flex gap-3 overflow-x-auto pb-2">
                {rdvKanbanDays.map((day) => {
                  const dayRows = rdvKanbanRows.filter((c) => c.solde_date === day);
                  return (
                    <div key={day} className="w-56 flex-shrink-0 rounded-md border border-neutral-200 bg-[#fafafa] p-2">
                      <div className="mb-2 px-1 text-xs font-semibold capitalize text-[#171717]">
                        {fmtDayColumn(day)}
                        <span className="ml-1 font-normal text-neutral-400">({dayRows.length})</span>
                      </div>
                      <div className="space-y-2">
                        {dayRows.map((c) => (
                          <div
                            key={c.id}
                            onClick={() => setRdvModalClientId(c.id)}
                            className="cursor-pointer rounded-md border border-neutral-200 bg-white p-2.5 text-xs hover:border-[#0070f3]"
                          >
                            <div className="text-neutral-500">{c.solde_rdv_heure}</div>
                            <div className="font-medium text-[#171717]">{c.nom || "Sans nom"}</div>
                            <div className="text-neutral-500">
                              {hotelDuRdv(clientHotels[c.id] || [], c) || "Hôtel ?"}
                            </div>
                            <div className="mt-1 text-neutral-500">
                              {libelleModeRdvCourt(c.solde_mode) || "—"}
                            </div>
                            {estPaiementCb(c.solde_mode) && (
                              <div className="mt-1 rounded bg-amber-400 px-1.5 py-0.5 text-center text-[10px] font-bold text-[#171717]">
                                {BADGE_TERMINAL_CB}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {sub === "appels" && (
        <div className="space-y-6">
          <div className="mb-3 rounded-md border border-dashed border-neutral-300 bg-white p-3">
            {appelNouveauContact ? (
              <div className="flex flex-wrap items-end gap-2">
                <div className="flex-1">
                  <label className="mb-1 block text-xs font-medium text-neutral-500">Nom</label>
                  <input
                    type="text"
                    value={appelNouveauNom}
                    onChange={(e) => setAppelNouveauNom(e.target.value)}
                    placeholder="Nom du prospect"
                    className="input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-neutral-500">Contact via</label>
                  <select
                    value={appelNouveauCanal}
                    onChange={(e) => setAppelNouveauCanal(e.target.value)}
                    className="input w-32"
                  >
                    {CANAUX.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div className="flex-1">
                  <label className="mb-1 block text-xs font-medium text-neutral-500">
                    Téléphone / pseudo / coordonnée
                  </label>
                  <input
                    type="text"
                    value={appelNouveauCoordonnee}
                    onChange={(e) => setAppelNouveauCoordonnee(e.target.value)}
                    placeholder="Numéro, pseudo Instagram…"
                    className="input"
                  />
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    if (!appelNouveauNom.trim() || !onAddClient) return;
                    const created = await onAddClient({
                      nom: appelNouveauNom.trim(),
                      telephone: appelNouveauCanal === "WhatsApp" ? appelNouveauCoordonnee.trim() : "",
                      canal: appelNouveauCanal,
                    });
                    if (created) {
                      if (appelNouveauCanal !== "WhatsApp" && appelNouveauCoordonnee.trim()) {
                        onUpdateClient(created.id, { pseudo_contact: appelNouveauCoordonnee.trim() });
                      }
                      setNewAppelClientId(created.id);
                      setAppelNouveauContact(false);
                      setAppelNouveauNom("");
                      setAppelNouveauCoordonnee("");
                      setAppelQuery(created.nom);
                    }
                  }}
                  disabled={!appelNouveauNom.trim()}
                  className="rounded-md bg-[#171717] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-40"
                >
                  Créer
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAppelNouveauContact(false);
                    setAppelNouveauNom("");
                    setAppelNouveauCoordonnee("");
                  }}
                  className="text-xs text-neutral-400 hover:text-[#171717] hover:underline"
                >
                  Annuler
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1">
                  <input
                    type="text"
                    value={appelClientChoisi ? appelClientChoisi.nom || "Sans nom" : appelQuery}
                    onChange={(e) => {
                      setAppelQuery(e.target.value);
                      setNewAppelClientId("");
                    }}
                    placeholder="Taper le nom du client ou du prospect…"
                    className="input w-full"
                  />
                  {appelMatches.length > 0 && (
                    <div className="absolute z-10 mt-1 w-full divide-y divide-neutral-100 overflow-hidden rounded-md border border-neutral-200 bg-white shadow-sm">
                      {appelMatches.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setNewAppelClientId(c.id);
                            setAppelQuery(c.nom || "Sans nom");
                          }}
                          className="block w-full px-3 py-1.5 text-left text-sm hover:bg-[#fafafa]"
                        >
                          {c.nom || "Sans nom"}
                          {c.statut && (
                            <span className="ml-1.5 text-xs text-neutral-400">({c.statut})</span>
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <input
                  type="date"
                  onChange={(e) => {
                    if (newAppelClientId && e.target.value) {
                      onUpdateClient(newAppelClientId, { prochain_appel_date: e.target.value });
                      setNewAppelClientId("");
                      setAppelQuery("");
                    }
                  }}
                  disabled={!newAppelClientId}
                  className="input w-40 disabled:opacity-40"
                />
                {onAddClient && (
                  <button
                    type="button"
                    onClick={() => {
                      setAppelNouveauContact(true);
                      setAppelNouveauNom(appelQuery);
                    }}
                    className="whitespace-nowrap text-xs text-[#0F5C56] hover:underline"
                  >
                    + Nouveau contact
                  </button>
                )}
              </div>
            )}
          </div>

          <div>
            <h3 className="font-heading mb-2 text-sm font-semibold text-[#171717]">
              Appels à passer aujourd&apos;hui
            </h3>
            {appelsDueRows.length === 0 && (
              <div className="text-sm text-neutral-400">Aucun appel programmé.</div>
            )}
            <div className="space-y-2">
              {appelsDueRows.map((c) => (
                <AppelRow
                  key={c.id}
                  c={c}
                  todayStr={todayStr}
                  assignee={personneAssigneeAppel(c.prochain_appel_date, c.prochain_appel_heure)}
                  onUpdateClient={onUpdateClient}
                  onOpenClient={onOpenClient}
                />
              ))}
            </div>
          </div>

          <div>
            <h3 className="font-heading mb-2 text-sm font-semibold text-[#171717]">
              Prochains appels à venir
            </h3>
            {appelsUpcomingRows.length === 0 && (
              <div className="text-sm text-neutral-400">Rien à venir pour l&apos;instant.</div>
            )}
            <div className="space-y-2">
              {appelsUpcomingRows.map((c) => (
                <AppelRow
                  key={c.id}
                  c={c}
                  todayStr={todayStr}
                  assignee={personneAssigneeAppel(c.prochain_appel_date, c.prochain_appel_heure)}
                  onUpdateClient={onUpdateClient}
                  onOpenClient={onOpenClient}
                />
              ))}
            </div>
          </div>
        </div>
      )}

      {sub === "aurevoir" && (
        <div className="space-y-8">
          <div>
            <h3 className="font-heading mb-3 text-sm font-semibold text-[#171717]">
              Messages de bon retour à envoyer (J+1)
            </h3>
            {auRevoirRows.length === 0 && (
              <div className="text-sm text-neutral-400">Rien à envoyer pour l&apos;instant.</div>
            )}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {auRevoirRows.map(({ c, dateCible }) => {
                const lateDays = daysBetween(todayStr, dateCible);
                const enRetard = lateDays > 1;
                return (
                  <div
                    key={c.id}
                    className={`overflow-hidden rounded-lg border bg-white p-3 shadow-sm ${
                      enRetard
                        ? "border-red-300"
                        : dateCible === todayStr
                        ? "border-[#f5a623]"
                        : "border-neutral-200"
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-medium text-neutral-500">
                        {fmtDate(dateCible)}
                        {dateCible === todayStr ? " — aujourd'hui" : ""}
                      </span>
                      <ClientNameLink
                        nom={c.nom}
                        onClick={() => onOpenClient(c.id)}
                        className="font-heading text-sm font-semibold text-[#171717] hover:underline"
                      />
                      <DateRangeBadge debut={c.date_debut} fin={c.date_fin} />
                    </div>
                    {enRetard && (
                      <div className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-red-600">
                        ⚠️ En retard — ce message aurait dû être envoyé il y a {lateDays} jour
                        {lateDays > 1 ? "s" : ""}
                      </div>
                    )}
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <button
                        onClick={() => copyText("aurevoir-" + c.id, auRevoirMessage(c.nom))}
                        className="rounded-full bg-[#171717] px-3 py-1 text-xs font-medium text-white hover:opacity-90"
                      >
                        {copiedKey === "aurevoir-" + c.id ? "Copié ✓" : "Copier le message"}
                      </button>
                      <label className="flex items-center gap-1.5 text-xs text-neutral-600">
                        <input
                          type="checkbox"
                          checked={c.au_revoir_envoye}
                          onChange={(e) =>
                            onUpdateClient(c.id, {
                              au_revoir_envoye: e.target.checked,
                              au_revoir_envoye_le: e.target.checked ? todayStr : null,
                            })
                          }
                        />
                        Envoyé
                      </label>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <button
              onClick={() => setAuRevoirEnvoyesOuvert((v) => !v)}
              className="mb-3 flex w-full items-center justify-between text-left"
            >
              <h3 className="font-heading text-sm font-semibold text-[#171717]">
                Envoyés récemment (3 derniers jours) — {auRevoirEnvoyesRecemment.length}
              </h3>
              <span className="text-xs font-medium text-[#666666]">
                {auRevoirEnvoyesOuvert ? "Replier ▴" : "Déplier ▾"}
              </span>
            </button>
            {auRevoirEnvoyesOuvert && (
              <>
                {auRevoirEnvoyesRecemment.length === 0 && (
                  <div className="text-sm text-neutral-400">Aucun envoi récent.</div>
                )}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {auRevoirEnvoyesRecemment.map((c) => (
                    <div
                      key={c.id}
                      className="overflow-hidden rounded-lg border border-green-200 bg-white p-3 shadow-sm"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-medium text-neutral-500">
                          Envoyé le {fmtDate(c.au_revoir_envoye_le)}
                        </span>
                        <ClientNameLink
                          nom={c.nom}
                          onClick={() => onOpenClient(c.id)}
                          className="font-heading text-sm font-semibold text-[#171717] hover:underline"
                        />
                        <DateRangeBadge debut={c.date_debut} fin={c.date_fin} />
                        <span className="ml-auto rounded-full bg-green-100 px-1.5 py-0.5 text-[11px] font-medium text-green-700">
                          Envoyé ✓
                        </span>
                      </div>
                      <label className="mt-3 flex items-center gap-1.5 text-xs text-neutral-600">
                        <input
                          type="checkbox"
                          checked={c.au_revoir_envoye}
                          onChange={(e) =>
                            onUpdateClient(c.id, {
                              au_revoir_envoye: e.target.checked,
                              au_revoir_envoye_le: e.target.checked ? todayStr : null,
                            })
                          }
                        />
                        Envoyé
                      </label>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>

          <div>
            <button
              onClick={() => setAuRevoirUpcomingOuvert((v) => !v)}
              className="mb-3 flex w-full items-center justify-between text-left"
            >
              <h3 className="font-heading text-sm font-semibold text-[#171717]">
                À venir — {auRevoirUpcomingRows.length}
              </h3>
              <span className="text-xs font-medium text-[#666666]">
                {auRevoirUpcomingOuvert ? "Replier ▴" : "Déplier ▾"}
              </span>
            </button>
            {auRevoirUpcomingOuvert && (
              <>
                {auRevoirUpcomingRows.length === 0 && (
                  <div className="text-sm text-neutral-400">Rien à venir pour l&apos;instant.</div>
                )}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {auRevoirUpcomingRows.map(({ c, dateCible }) => (
                    <div
                      key={c.id}
                      className="overflow-hidden rounded-lg border border-neutral-200 bg-white p-3 shadow-sm"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-medium text-neutral-500">{fmtDate(dateCible)}</span>
                        <ClientNameLink
                          nom={c.nom}
                          onClick={() => onOpenClient(c.id)}
                          className="font-heading text-sm font-semibold text-[#171717] hover:underline"
                        />
                        <DateRangeBadge debut={c.date_debut} fin={c.date_fin} />
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {sub === "avis" && (
        <div className="space-y-6">
          <div>
            <h3 className="font-heading mb-2 text-sm font-semibold text-[#171717]">
              Demandes d&apos;avis à envoyer (J+7)
            </h3>
            {avisRows.length === 0 && (
              <div className="text-sm text-neutral-400">Rien à envoyer pour l&apos;instant.</div>
            )}
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
              {avisRows.map(({ c, dateCible }) => {
                const lateDays = daysBetween(todayStr, dateCible);
                const enRetard = lateDays > 2;
                return (
                  <div
                    key={c.id}
                    className={`overflow-hidden rounded-md border bg-white p-2 text-xs shadow-sm ${
                      enRetard
                        ? "border-red-300"
                        : dateCible === todayStr
                        ? "border-[#f5a623]"
                        : "border-neutral-200"
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="text-[11px] font-medium text-neutral-500">
                        {fmtDate(dateCible)}
                        {dateCible === todayStr ? " — auj." : ""}
                      </span>
                      <ClientNameLink
                        nom={c.nom}
                        onClick={() => onOpenClient(c.id)}
                        className="font-heading text-xs font-semibold text-[#171717] hover:underline"
                      />
                      <DateRangeBadge debut={c.date_debut} fin={c.date_fin} />
                    </div>
                    {enRetard && (
                      <div className="mt-1 text-[11px] font-semibold text-red-600">
                        ⚠️ En retard de {lateDays} j.
                      </div>
                    )}
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <button
                        onClick={() => copyText("avis-" + c.id, avisMessage(c.nom))}
                        className="rounded-full bg-[#171717] px-2 py-0.5 text-[11px] font-medium text-white hover:opacity-90"
                      >
                        {copiedKey === "avis-" + c.id ? "Copié ✓" : "Copier"}
                      </button>
                      <label className="flex items-center gap-1 text-[11px] text-neutral-600">
                        <input
                          type="checkbox"
                          checked={c.avis_envoye}
                          onChange={(e) =>
                            onUpdateClient(c.id, {
                              avis_envoye: e.target.checked,
                              avis_envoye_le: e.target.checked ? todayStr : null,
                            })
                          }
                        />
                        Envoyé
                      </label>
                      <AvisStatutSelector
                        value={c.avis_statut}
                        onChange={(v) => onUpdateClient(c.id, avisStatutPatch(v))}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <button
              onClick={() => setAvisEnvoyesOuvert((v) => !v)}
              className="mb-2 flex w-full items-center justify-between text-left"
            >
              <h3 className="font-heading text-sm font-semibold text-[#171717]">
                Envoyés récemment (3 derniers jours) — {avisEnvoyesRecemment.length}
              </h3>
              <span className="text-xs font-medium text-[#666666]">
                {avisEnvoyesOuvert ? "Replier ▴" : "Déplier ▾"}
              </span>
            </button>
            {avisEnvoyesOuvert && (
              <>
                {avisEnvoyesRecemment.length === 0 && (
                  <div className="text-sm text-neutral-400">Aucun envoi récent.</div>
                )}
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                  {avisEnvoyesRecemment.map((c) => (
                    <div
                      key={c.id}
                      className="overflow-hidden rounded-md border border-green-200 bg-white p-2 text-xs shadow-sm"
                    >
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="text-[11px] font-medium text-neutral-500">
                          Envoyé le {fmtDate(c.avis_envoye_le)}
                        </span>
                        <ClientNameLink
                          nom={c.nom}
                          onClick={() => onOpenClient(c.id)}
                          className="font-heading text-xs font-semibold text-[#171717] hover:underline"
                        />
                        <DateRangeBadge debut={c.date_debut} fin={c.date_fin} />
                        <span className="ml-auto rounded-full bg-green-100 px-1.5 py-0.5 text-[10px] font-medium text-green-700">
                          Envoyé ✓
                        </span>
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <label className="flex items-center gap-1 text-[11px] text-neutral-600">
                          <input
                            type="checkbox"
                            checked={c.avis_envoye}
                            onChange={(e) =>
                              onUpdateClient(c.id, {
                                avis_envoye: e.target.checked,
                                avis_envoye_le: e.target.checked ? todayStr : null,
                              })
                            }
                          />
                          Envoyé
                        </label>
                        <AvisStatutSelector
                          value={c.avis_statut}
                          onChange={(v) => onUpdateClient(c.id, avisStatutPatch(v))}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>

          <div>
            <button
              onClick={() => setAvisNePasDemanderOuvert((v) => !v)}
              className="mb-2 flex w-full items-center justify-between text-left"
            >
              <h3 className="font-heading text-sm font-semibold text-[#171717]">
                À ne pas demander récemment (3 derniers jours) — {avisNePasDemanderRecemment.length}
              </h3>
              <span className="text-xs font-medium text-[#666666]">
                {avisNePasDemanderOuvert ? "Replier ▴" : "Déplier ▾"}
              </span>
            </button>
            {avisNePasDemanderOuvert && (
              <>
                {avisNePasDemanderRecemment.length === 0 && (
                  <div className="text-sm text-neutral-400">Rien de récent.</div>
                )}
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                  {avisNePasDemanderRecemment.map((c) => (
                    <div
                      key={c.id}
                      className="overflow-hidden rounded-md border border-neutral-200 bg-white p-2 text-xs shadow-sm"
                    >
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="text-[11px] font-medium text-neutral-500">
                          Le {fmtDate(c.avis_ne_pas_demander_le)}
                        </span>
                        <ClientNameLink
                          nom={c.nom}
                          onClick={() => onOpenClient(c.id)}
                          className="font-heading text-xs font-semibold text-[#171717] hover:underline"
                        />
                        <DateRangeBadge debut={c.date_debut} fin={c.date_fin} />
                        <span className="ml-auto rounded-full bg-neutral-200 px-1.5 py-0.5 text-[10px] font-medium text-neutral-700">
                          À ne pas demander
                        </span>
                      </div>
                      <div className="mt-1.5">
                        <AvisStatutSelector
                          value={c.avis_statut}
                          onChange={(v) => onUpdateClient(c.id, avisStatutPatch(v))}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>

          <div>
            <button
              onClick={() => setAvisUpcomingOuvert((v) => !v)}
              className="mb-2 flex w-full items-center justify-between text-left"
            >
              <h3 className="font-heading text-sm font-semibold text-[#171717]">
                À venir — {avisUpcomingRows.length}
              </h3>
              <span className="text-xs font-medium text-[#666666]">
                {avisUpcomingOuvert ? "Replier ▴" : "Déplier ▾"}
              </span>
            </button>
            {avisUpcomingOuvert && (
              <>
                {avisUpcomingRows.length === 0 && (
                  <div className="text-sm text-neutral-400">Rien à venir pour l&apos;instant.</div>
                )}
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                  {avisUpcomingRows.map(({ c, dateCible }) => (
                    <div
                      key={c.id}
                      className="overflow-hidden rounded-md border border-neutral-200 bg-white p-2 text-xs shadow-sm"
                    >
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="text-[11px] font-medium text-neutral-500">{fmtDate(dateCible)}</span>
                        <ClientNameLink
                          nom={c.nom}
                          onClick={() => onOpenClient(c.id)}
                          className="font-heading text-xs font-semibold text-[#171717] hover:underline"
                        />
                        <DateRangeBadge debut={c.date_debut} fin={c.date_fin} />
                      </div>
                      <div className="mt-1.5">
                        <AvisStatutSelector
                          value={c.avis_statut}
                          onChange={(v) => onUpdateClient(c.id, avisStatutPatch(v))}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {sub === "verifs" && (
        <div className="space-y-8">
          <div>
            <h3 className="font-heading mb-3 text-sm font-semibold text-[#171717]">
              Dossiers à vérifier ({verifsRows.length})
            </h3>
            <p className="mb-3 text-xs text-neutral-400">
              Clients confirmés dont le séjour arrive (ou a déjà commencé), jamais vérifiés, ou modifiés
              depuis leur dernière vérification. Clique un dossier pour l&apos;ouvrir avec sa checklist à
              côté — tout cocher avant de signer, ce qui est déjà coché reste enregistré si tu reviens
              plus tard.
            </p>
            <input
              type="text"
              value={verifSearch}
              onChange={(e) => setVerifSearch(e.target.value)}
              placeholder="Rechercher un client…"
              className="mb-3 w-full max-w-sm rounded-[8px] border border-[#eaeaea] bg-white px-3 py-2 text-sm"
            />
            {verifsRowsFiltered.length === 0 && (
              <div className="text-sm text-neutral-400">
                {verifSearch.trim() ? "Aucun dossier à vérifier pour cette recherche." : "Rien à vérifier pour l'instant."}
              </div>
            )}
            <div className="space-y-4">
              {verifsGroupes.map((groupe) => (
                <div key={groupe.label}>
                  <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
                    {groupe.label} ({groupe.rows.length})
                  </p>
                  <div className="divide-y divide-neutral-100 overflow-hidden rounded-lg border border-neutral-200 bg-white">
                    {groupe.rows.map(({ client: c }) => {
                      // Progression de la checklist pour ce dossier — même
                      // calcul que VerifDossierDrawer (checklistVisibleFor),
                      // pour afficher le badge "en attente" sans avoir à
                      // ouvrir le panneau, et pour bloquer ce bouton raccourci
                      // de la même façon que celui du panneau.
                      const clientReservations = reservations.filter((r) => r.client_id === c.id);
                      const clientRemboursements = remboursements.filter((r) => r.client_id === c.id);
                      const visible = checklistVisibleFor({
                        reservations: clientReservations,
                        catalogue,
                        remboursements: clientRemboursements,
                        client: c,
                      });
                      const cochesSet = verifCoches[c.id] || new Set<string>();
                      const nbCoches = visible.filter((it) => cochesSet.has(it.code)).length;
                      const nbTotal = visible.length;
                      const complet = nbTotal > 0 && nbCoches === nbTotal;
                      return (
                        <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <ClientNameLink
                              nom={c.nom}
                              onClick={() => setVerifDrawerClientId(c.id)}
                              className="font-heading text-sm font-semibold text-[#171717] hover:underline"
                            />
                            <DateRangeBadge debut={c.date_debut} fin={c.date_fin} />
                            {nbCoches > 0 && !complet && (
                              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-700">
                                ⏳ En attente ({nbCoches}/{nbTotal})
                              </span>
                            )}
                            {complet && (
                              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                                ✓ Prêt à signer
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            disabled={!complet}
                            onClick={() => complet && validerVerification(c)}
                            title={complet ? undefined : "Ouvre le dossier pour cocher le reste avant de signer"}
                            className={
                              complet
                                ? "rounded-full bg-[#171717] px-3 py-1 text-xs font-medium text-white hover:opacity-90"
                                : "cursor-not-allowed rounded-full bg-neutral-200 px-3 py-1 text-xs font-medium text-neutral-400"
                            }
                          >
                            Vérifié — signer {monPrenom || ""}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {verifDrawerClientId &&
        (() => {
          const client = clients.find((cl) => cl.id === verifDrawerClientId);
          if (!client) return null;
          return (
            <VerifDossierDrawer
              client={client}
              monPrenom={monPrenom || ""}
              onValider={(c) => {
                validerVerification(c);
                setVerifDrawerClientId(null);
              }}
              onClose={() => setVerifDrawerClientId(null)}
              onJumpToClient={(id) => setVerifDrawerClientId(id)}
              allClients={clients}
              onChangeClient={onUpdateClient}
              onDeleteClient={async (id) => {
                const ok = await onDeleteClientById?.(id);
                setVerifDrawerClientId(null);
                return !!ok;
              }}
              onDuplicateAsNewStay={(source) => onDuplicateAsNewStay?.(source)}
              canSeeMargins={isDirection}
              catalogue={catalogue}
              catalogueTarifs={catalogueTarifs || {}}
              transfertTarifs={transfertTarifs || {}}
              catalogueOptions={catalogueOptions || {}}
              packs={packs || []}
              onOpenHelp={() => onOpenHelp?.()}
              reservations={reservations}
              remboursements={remboursements}
              paiementsEtapes={paiementsEtapes}
            />
          );
        })()}

      {sub === "doublons" && onFusionnerDoublon && (
        <DoublonsAView
          clients={clients}
          onOpenClient={onOpenClient}
          onFusionner={onFusionnerDoublon}
          onPasUnDoublon={(id) => onUpdateClient(id, { doublon_traite: true })}
        />
      )}
      {sub === "remb" && (
        <div className="space-y-8">
          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-heading text-sm font-semibold text-[#171717]">
                À faire ({remboursementsEnAttente.length})
              </h3>
              {remboursementsEnAttente.length > 0 && (
                <span className="rounded-full bg-red-100 px-2.5 py-1 text-sm font-semibold text-red-700">
                  Total à rembourser : {euros(totalARembourser)} €
                </span>
              )}
            </div>
            {remboursementsEnAttente.length === 0 && (
              <div className="text-sm text-neutral-400">Rien en attente.</div>
            )}
            <div className="space-y-2">
              {(() => {
                const parClient = new Map<string, Remboursement[]>();
                remboursementsEnAttente.forEach((r) => {
                  parClient.set(r.client_id, [...(parClient.get(r.client_id) || []), r]);
                });
                return Array.from(parClient.entries()).map(([clientId, rembs]) => {
                  const client = clients.find((c) => c.id === clientId);
                  if (!client) return null;
                  const totalClient = rembs.reduce((s, r) => s + (Number(r.montant) || 0), 0);
                  // L'adresse PayPal du remboursement lui-même (r.paypal_email) prime sur
                  // celle du client — elle peut différer d'un remboursement à l'autre, ou
                  // avoir été saisie directement sur ce remboursement sans mettre à jour la
                  // fiche client.
                  const paypalAAfficher = rembs.find((r) => r.mode === "PayPal" && r.paypal_email)?.paypal_email || client.paypal_email;
                  return (
                    <div key={clientId} className="overflow-hidden rounded-lg border border-neutral-200 bg-white shadow-sm">
                      <div className="border-b border-neutral-100 px-3 py-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5">
                            <ClientNameLink
                              nom={client.nom}
                              onClick={() => onOpenClient(client.id)}
                              className="font-heading text-sm font-semibold text-[#171717] hover:underline"
                            />
                            {paypalAAfficher && (
                              <span className="text-xs text-neutral-400">— {paypalAAfficher}</span>
                            )}
                          </span>
                          <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">
                            Total à rembourser : {euros(totalClient)} €
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setMarquerRembourseIds(rembs.map((r) => r.id))}
                          className="mt-2 rounded-md border border-emerald-700 bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700"
                        >
                          ✓ Remboursement effectué — total ({euros(totalClient)} €)
                        </button>
                      </div>
                      <div className="divide-y divide-neutral-100">
                        {rembs.map((r) => {
                          const activite = reservations.find((res) => res.id === r.activite_id);
                          return (
                            <div key={r.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                              <button
                                type="button"
                                onClick={() => setOpenRembModalId(r.id)}
                                className="flex-1 text-left hover:underline"
                              >
                                <span className="text-[#171717]">
                                  Annulation {activite?.nom_activite || "activité"} {fmtDDMM(r.date_probleme)}
                                  {activite?.date_debut ? ` - prévue le ${fmtDDMM(activite.date_debut)}` : ""}
                                </span>
                              </button>
                              <span className="shrink-0 font-medium text-red-600">{euros(r.montant)} €</span>
                              <button
                                type="button"
                                onClick={() => setMarquerRembourseIds([r.id])}
                                title="Marquer ce remboursement effectué"
                                className="shrink-0 rounded-md border border-emerald-600 bg-white px-2 py-1 text-[11px] font-semibold text-emerald-700 shadow-sm hover:bg-emerald-50"
                              >
                                ✓ Effectué
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          </div>

          {openRembModalId &&
            (() => {
              const r = remboursements.find((x) => x.id === openRembModalId);
              if (!r) return null;
              const client = clients.find((c) => c.id === r.client_id);
              if (!client) return null;
              const activite = reservations.find((res) => res.id === r.activite_id);
              return (
                <div
                  className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
                  onClick={() => setOpenRembModalId(null)}
                >
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="flex max-h-[85dvh] w-full max-w-md flex-col overflow-hidden rounded-lg border border-neutral-200 bg-white shadow-xl"
                  >
                    <div className="flex flex-shrink-0 items-center justify-between border-b border-neutral-100 px-3 py-2">
                      <ClientNameLink
                        nom={client.nom}
                        onClick={() => onOpenClient(client.id)}
                        className="text-sm font-medium text-[#171717] hover:underline"
                      />
                      <div className="flex items-center gap-2">
                        {isDirection && onDeleteRemboursement && (
                          <button
                            type="button"
                            onClick={() => {
                              if (window.confirm("Supprimer ce remboursement ? Cette action est irréversible.")) {
                                onDeleteRemboursement(r.id);
                                setOpenRembModalId(null);
                              }
                            }}
                            title="Supprimer ce remboursement (Direction)"
                            className="flex h-6 w-6 items-center justify-center rounded-full bg-red-50 text-red-600 hover:bg-red-100"
                          >
                            🗑
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setOpenRembModalId(null)}
                          className="text-neutral-400 hover:text-[#171717]"
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                    <div className="min-h-0 overflow-y-auto">
                      <RemboursementSummaryCard r={r} client={client} activiteLiee={activite} />
                    </div>
                  </div>
                </div>
              );
            })()}

          {marquerRembourseIds &&
            (() => {
              const cibles = remboursements.filter((r) => marquerRembourseIds.includes(r.id));
              if (cibles.length === 0) return null;
              const client = clients.find((c) => c.id === cibles[0].client_id);
              if (!client) return null;
              const montantTotal = cibles.reduce((s, r) => s + (Number(r.montant) || 0), 0);
              const manqueInfo = cibles.find(
                (r) =>
                  (r.mode === "PayPal" && !r.paypal_email) ||
                  (r.mode === "Virement bancaire" && !r.rib_photo_path)
              );
              const manqueRaisonAutre = cibles.find((r) => r.raison === "Autre" && !r.raison_autre.trim());
              const infosManquantes = manqueInfo
                ? manqueInfo.mode === "PayPal"
                  ? "Adresse PayPal manquante"
                  : "RIB manquant"
                : manqueRaisonAutre
                  ? "Raison « Autre » à préciser"
                  : undefined;
              return (
                <MarquerRembourseModal
                  clientNom={client.nom || "Sans nom"}
                  montantTotal={montantTotal}
                  nbRemboursements={cibles.length}
                  infosManquantes={infosManquantes}
                  onClose={() => setMarquerRembourseIds(null)}
                  onConfirm={async (photoPath) => {
                    const nowIso = new Date().toISOString();
                    for (const r of cibles) {
                      onUpdateRemboursement(r.id, {
                        statut: "Effectué",
                        date_remboursement: localDateStr(new Date()),
                        date_remboursement_ts: nowIso,
                        preuve_photo_path: photoPath,
                      });
                    }
                    setMarquerRembourseIds(null);
                  }}
                />
              );
            })()}

          <div>
            <h3 className="font-heading mb-2 text-sm font-semibold text-[#171717]">Effectués</h3>
            {remboursementsEffectuesParMoisSemaine.length === 0 &&
              remboursementsSansDate.length === 0 && (
                <div className="text-sm text-neutral-400">Aucun remboursement effectué.</div>
              )}
            <div className="space-y-6">
              {remboursementsEffectuesParMoisSemaine.map(({ mois, semaines }) => (
                <div key={mois}>
                  <h4 className="mb-2 text-sm font-semibold capitalize text-[#8B4531]">
                    {fmtMonthLabel(mois)}
                  </h4>
                  <div className="space-y-4">
                    {semaines.map(([semaine, rows]) => (
                      <div key={semaine}>
                        <p className="mb-2 text-xs font-medium text-neutral-400">
                          Semaine du {fmtDate(semaine)}
                        </p>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {rows.map((r) => {
                            const client = clients.find((c) => c.id === r.client_id);
                            if (!client) return null;
                            const activite = reservations.find((res) => res.id === r.activite_id);
                            const key = "remb-" + r.id;
                            return (
                              <RemboursementCard
                                key={r.id}
                                r={r}
                                client={client}
                                activite={activite}
                                isOpen={!!expanded[key]}
                                onToggle={() => toggleExpand(key)}
                                onOpenClient={onOpenClient}
                                isDirection={isDirection}
                                onDelete={
                                  onDeleteRemboursement
                                    ? () => {
                                        if (window.confirm("Supprimer ce remboursement ? Cette action est irréversible."))
                                          onDeleteRemboursement(r.id);
                                      }
                                    : undefined
                                }
                              />
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
              {remboursementsSansDate.length > 0 && (
                <div>
                  <h4 className="mb-2 text-sm font-semibold text-neutral-400">Date inconnue</h4>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {remboursementsSansDate.map((r) => {
                      const client = clients.find((c) => c.id === r.client_id);
                      if (!client) return null;
                      const activite = reservations.find((res) => res.id === r.activite_id);
                      const key = "remb-" + r.id;
                      return (
                        <RemboursementCard
                          key={r.id}
                          r={r}
                          client={client}
                          activite={activite}
                          isOpen={!!expanded[key]}
                          onToggle={() => toggleExpand(key)}
                          onOpenClient={onOpenClient}
                          isDirection={isDirection}
                          onDelete={
                            onDeleteRemboursement
                              ? () => {
                                  if (window.confirm("Supprimer ce remboursement ? Cette action est irréversible."))
                                    onDeleteRemboursement(r.id);
                                }
                              : undefined
                          }
                        />
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {sub === "attente48h" && (
        <div>
          <h3 className="font-heading mb-2 text-sm font-semibold text-[#171717]">
            Dossiers en attente de réponse depuis plus de 48h ({attente48hRows.length})
          </h3>
          <p className="mb-3 text-xs text-neutral-500">
            Le client a écrit et personne de l&apos;équipe ne lui a répondu depuis. Étape et résumé
            détectés automatiquement à partir de la conversation.
          </p>
          {attente48hRows.length === 0 && (
            <div className="text-sm text-neutral-400">Aucun dossier en attente pour l&apos;instant.</div>
          )}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {attente48hRows.map(({ c, heures }) => (
              <AttenteRow key={c.id} client={c} heures={heures} onOpenClient={onOpenClient} />
            ))}
          </div>
        </div>
      )}

      {sub === "billets" && (
        <div>
          <h3 className="font-heading mb-2 text-sm font-semibold text-[#171717]">
            Billets d&apos;avion — pour Hossam
          </h3>

          <div className="mb-3 flex flex-wrap gap-2">
            <button
              onClick={() => setBilletsMonthFilter("a_venir")}
              className={`rounded-full border px-3 py-1.5 text-xs font-medium ${
                billetsMonthFilter === "a_venir"
                  ? "border-[#171717] bg-[#171717] text-white"
                  : "border-neutral-300 bg-white text-neutral-600"
              }`}
            >
              À venir
            </button>
            <button
              onClick={() => setBilletsMonthFilter("en_attente")}
              className={`rounded-full border px-3 py-1.5 text-xs font-medium ${
                billetsMonthFilter === "en_attente"
                  ? "border-[#171717] bg-[#171717] text-white"
                  : "border-neutral-300 bg-white text-neutral-600"
              }`}
            >
              En attente
            </button>
            {billetsMonthKeys.map((ym) => (
              <button
                key={ym}
                onClick={() => setBilletsMonthFilter(ym)}
                className={`rounded-full border px-3 py-1.5 text-xs font-medium ${
                  billetsMonthFilter === ym
                    ? "border-[#171717] bg-[#171717] text-white"
                    : "border-neutral-300 bg-white text-neutral-600"
                }`}
              >
                {fmtMonthLabel(ym)}
              </button>
            ))}
          </div>

          {billetsRows.length === 0 && (
            <div className="text-sm text-neutral-400">
              Aucune activité avec billet à gérer pour cette période.
            </div>
          )}
          {billetsRows.length > 0 && (
            <div className="overflow-x-auto rounded-[6px] border border-[#eaeaea] bg-white">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[10px] font-semibold uppercase tracking-wide text-[#666666]">
                    <th className="px-3 pb-2 pt-3 font-medium">Date</th>
                    <th className="px-3 pb-2 pt-3 font-medium">Client</th>
                    <th className="px-3 pb-2 pt-3 font-medium">PAX</th>
                    <th className="px-3 pb-2 pt-3 font-medium">Étape</th>
                    <th className="px-3 pb-2 pt-3 font-medium">Trajet</th>
                  </tr>
                </thead>
                <tbody>
                  {billetsRows.map((r, i) => {
                    const client = clients.find((c) => c.id === r.client_id);
                    if (!client) return null;
                    const { nbAd, nbEnf } = participantsFor(r, client);
                    const pax =
                      r.pax_override ||
                      `${nbAd} adultes${nbEnf ? `, ${nbEnf} enfant(s)${agesLabel(client.ages_enfants)}` : ""}`;
                    const isCaire = isLeCaireEnAvion(r.nom_activite);
                    const attenteBadge = billetAttenteBadge(r.billet_etape);
                    const sameDateAsPrev = i > 0 && billetsRows[i - 1].billet_date === r.billet_date;
                    return (
                      <tr
                        key={r.id}
                        onClick={() => setSelectedBilletId(r.id)}
                        className={`cursor-pointer hover:bg-[#fafafa] ${sameDateAsPrev ? "border-t border-dashed border-[#eaeaea]" : "border-t-2 border-[#eaeaea]"}`}
                      >
                        <td className="whitespace-nowrap px-3 py-2.5 align-top text-[#666666]">
                          {!sameDateAsPrev && (r.billet_date ? fmtDate(r.billet_date) : "Date ?")}
                        </td>
                        <td className="px-3 py-2.5 align-top">
                          <span
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenClient(client.id);
                            }}
                            className="cursor-pointer font-medium text-[#171717] hover:underline"
                          >
                            {client.nom || "Sans nom"}
                          </span>
                          {(r.billet_liens || []).length > 0 && (
                            <span className="ml-1.5 text-xs text-[#0F5C56]">✓ billet reçu</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 align-top text-neutral-500">{pax}</td>
                        <td className="whitespace-nowrap px-3 py-2.5 align-top">
                          {attenteBadge ? (
                            <span
                              className={`rounded-full px-2 py-0.5 text-xs font-medium ${attenteBadge.className}`}
                            >
                              {attenteBadge.label}
                            </span>
                          ) : (
                            <span className="text-neutral-600">{billetEtapeShortLabel(r.billet_etape)}</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 align-top text-neutral-500">
                          {r.billet_ville_depart || "?"} {isCaire ? "⇄" : "→"}{" "}
                          {r.billet_ville_arrivee || "?"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {selectedBilletId &&
            (() => {
              const r = reservations.find((row) => row.id === selectedBilletId);
              const client = r && clients.find((c) => c.id === r.client_id);
              if (!r || !client) return null;
              return (
                <BilletDetailModal
                  r={r}
                  client={client}
                  copiedKey={copiedKey}
                  onCopy={copyText}
                  onOpenClient={onOpenClient}
                  onUpdateReservation={onUpdateReservation}
                  onOpenActivity={() => onOpenReservationActivity(r.id)}
                  onClose={() => setSelectedBilletId(null)}
                />
              );
            })()}
        </div>
      )}

      {sub === "activites" && (
        <div>
          <h3 className="font-heading mb-2 text-sm font-semibold text-[#171717]">
            Activités en attente de validation
          </h3>
          <p className="mb-3 text-xs text-neutral-500">
            Activités encore en Brouillon — souvent parce qu&apos;une info requise a été passée à
            l&apos;ajout (pointure, vol du client…) et jamais complétée depuis.
          </p>

          {activitesEnAttenteRows.length === 0 && (
            <div className="text-sm text-neutral-400">Aucune activité en attente.</div>
          )}
          {activitesEnAttenteRows.length > 0 && (
            <div className="overflow-x-auto rounded-[6px] border border-[#eaeaea] bg-white">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[10px] font-semibold uppercase tracking-wide text-[#666666]">
                    <th className="px-3 pb-2 pt-3 font-medium">Date</th>
                    <th className="px-3 pb-2 pt-3 font-medium">Client</th>
                    <th className="px-3 pb-2 pt-3 font-medium">Activité</th>
                    <th className="px-3 pb-2 pt-3 font-medium">Champs manquants</th>
                  </tr>
                </thead>
                <tbody>
                  {activitesEnAttenteRows.map((r, i) => {
                    const client = clients.find((c) => c.id === r.client_id);
                    if (!client) return null;
                    const catalogueItem = catalogue.find((a) => a.id === r.catalogue_item_id);
                    const missing = missingChampsFor(r, catalogueItem);
                    const sameDateAsPrev =
                      i > 0 && activitesEnAttenteRows[i - 1].date_debut === r.date_debut;
                    return (
                      <tr
                        key={r.id}
                        onClick={() => setSelectedActiviteEnAttenteId(r.id)}
                        className={`cursor-pointer hover:bg-[#fafafa] ${sameDateAsPrev ? "border-t border-dashed border-[#eaeaea]" : "border-t-2 border-[#eaeaea]"}`}
                      >
                        <td className="whitespace-nowrap px-3 py-2.5 align-top text-[#666666]">
                          {!sameDateAsPrev && (r.date_debut ? fmtDate(r.date_debut) : "Date ?")}
                        </td>
                        <td className="px-3 py-2.5 align-top">
                          <span
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenClient(client.id);
                            }}
                            className="cursor-pointer font-medium text-[#171717] hover:underline"
                          >
                            {client.nom || "Sans nom"}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 align-top text-neutral-600">
                          {cleanActivityTitle(r.nom_activite) || "Activité"}
                        </td>
                        <td className="px-3 py-2.5 align-top text-red-600">
                          {missing.length > 0 ? missing.join(", ") : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {selectedActiviteEnAttenteId &&
            (() => {
              const r = reservations.find((row) => row.id === selectedActiviteEnAttenteId);
              const client = r && clients.find((c) => c.id === r.client_id);
              if (!r || !client) return null;
              return (
                <ActiviteEnAttenteDetailModal
                  r={r}
                  client={client}
                  catalogue={catalogue}
                  onOpenClient={onOpenClient}
                  onClose={() => setSelectedActiviteEnAttenteId(null)}
                />
              );
            })()}
        </div>
      )}

      {sub === "paypal" && (
        <div className="flex items-start gap-6">
          <div className="min-w-0 flex-1">
            <h3 className="font-heading mb-2 text-sm font-semibold text-[#171717]">
              Paiements PayPal — à rattacher
            </h3>
            <p className="mb-3 text-xs text-neutral-500">
              Reçus automatiquement dès qu&apos;un client paie sur le compte PayPal de l&apos;agence.
              Rattacher un paiement remplit directement l&apos;acompte du dossier.
            </p>
            {/* Ce que les frais PayPal coûtent à l'agence : le geste est
                invisible une fois le dossier réglé, donc il se totalise
                ici, là où l'équipe traite les paiements (demande de
                Mélanie, 2026-12-20). */}
            {(() => {
              const moisCourant = todayStr.slice(0, 7);
              const d = new Date(`${moisCourant}-01T12:00:00`);
              d.setMonth(d.getMonth() - 1);
              const moisPrecedent = d.toISOString().slice(0, 7);
              const totalMois = fraisOffertsDuMois(paypalPaiements, moisCourant);
              const totalPrecedent = fraisOffertsDuMois(paypalPaiements, moisPrecedent);
              const nbMois = paypalPaiements.filter(
                (p) =>
                  Number(p.frais_offerts) > 0 &&
                  (p.paypal_recu_le || "").slice(0, 7) === moisCourant
              ).length;
              if (totalMois === 0 && totalPrecedent === 0) return null;
              return (
                <div className="mb-3 rounded-md border border-[#0F5C56]/30 bg-[#0F5C56]/5 px-3 py-2 text-sm text-[#0F5C56]">
                  <span className="font-medium">
                    Frais PayPal offerts ce mois-ci : {euros(totalMois)} €
                  </span>
                  <span className="text-xs">
                    {" "}
                    ({nbMois} paiement{nbMois > 1 ? "s" : ""}
                    {totalPrecedent > 0 ? ` · mois précédent : ${euros(totalPrecedent)} €` : ""})
                  </span>
                </div>
              );
            })()}
            {paypalPaiements.filter((p) => !p.rattache_client_id && !p.masque).length === 0 ? (
              <div className="text-sm text-neutral-400">Aucun paiement en attente de rattachement.</div>
            ) : (
              <div className="space-y-2">
                {paypalPaiements
                  .filter((p) => !p.rattache_client_id && !p.masque)
                  .map((p) => (
                    <PaypalPaiementRow
                      key={p.id}
                      paiement={p}
                      clients={clients}
                      onRattacher={(clientId, type, fraisOfferts) =>
                        onRattacherPaiement(p.id, clientId, type, fraisOfferts)
                      }
                      onIgnorer={onMasquerPaiement ? () => onMasquerPaiement(p.id) : undefined}
                    />
                  ))}
              </div>
            )}

            {/* Même besoin que la liste PayPal ci-dessus, mais pour les
                virements bancaires : jusqu'ici invisibles nulle part dans le
                CRM tant qu'une employée ne pensait pas à aller vérifier une
                fiche précise — demande de Mélanie, 2026-10-28, après avoir dû
                chercher à la main à qui correspondait un virement reçu par
                Hossam. Couvre les 3 endroits où un virement peut être
                attendu : acompte, solde, et reprise (nouvelle activité
                ajoutée après un solde déjà réglé) — jamais "Client annulé",
                dont les paiements en attente n'ont plus lieu d'être. */}
            {(() => {
              type LigneVirement = { client: Client; type: string; montant: number };
              const lignes: LigneVirement[] = [];
              clients
                .filter((c) => c.statut !== "Client annulé")
                .forEach((c) => {
                  if (
                    c.acompte_mode === "Virement bancaire" &&
                    c.acompte_valide &&
                    !c.acompte_paye &&
                    Number(c.acompte_montant) > 0
                  ) {
                    lignes.push({ client: c, type: "Acompte", montant: Number(c.acompte_montant) });
                  }
                  if (c.solde_mode === "Virement bancaire" && !c.solde_paye && Number(c.solde_montant) > 0) {
                    lignes.push({ client: c, type: "Solde", montant: Number(c.solde_montant) });
                  }
                  if (c.reprise_mode === "Virement bancaire" && Number(c.reprise_montant) > 0) {
                    lignes.push({ client: c, type: "Nouvelle activité", montant: Number(c.reprise_montant) });
                  }
                });
              return (
                <div className="mt-6">
                  <h3 className="font-heading mb-2 text-sm font-semibold text-[#171717]">
                    Virements bancaires — en attente
                  </h3>
                  {lignes.length === 0 ? (
                    <div className="text-sm text-neutral-400">Aucun virement en attente.</div>
                  ) : (
                    <div className="space-y-2">
                      {lignes.map((l, i) => (
                        <button
                          key={`${l.client.id}-${i}`}
                          onClick={() => onOpenClient(l.client.id)}
                          className="flex w-full items-center justify-between rounded-md border border-neutral-200 bg-white px-3 py-2 text-left text-sm hover:bg-[#fafafa]"
                        >
                          <span className="text-[#171717]">
                            {l.client.nom || "Sans nom"}{" "}
                            <span className="text-xs text-neutral-400">
                              ({l.type}
                              {l.client.date_debut ? ` · ${fmtDate(l.client.date_debut)}` : ""})
                            </span>
                          </span>
                          <span className="font-amounts font-medium text-[#171717]">{euros(l.montant)} €</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
          <PaypalHistorique paypalPaiements={paypalPaiements} clients={clients} onOpenClient={onOpenClient} />
        </div>
      )}
    </div>
  );
}
