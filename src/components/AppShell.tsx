"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { montantFrais, offrirFraisPaypalDb } from "@/lib/fraisPaypal";
import { fetchAllRows } from "@/lib/supabase/fetchAll";
import {
  AcompteAlerte,
  AssouanVerification,
  BusEscalation,
  CatalogueFaq,
  CatalogueItem,
  CatalogueJour,
  CatalogueModificationRequest,
  CatalogueOption,
  CatalogueTarif,
  CatalogueTransfertTarif,
  Client,
  ClientHotel,
  Conge,
  DemandeReservation,
  EMPTY_CLIENT,
  JourEscalation,
  PaiementEtape,
  PaiementPrevu,
  Pack,
  PaypalPaiement,
  PlanningShift,
  Profile,
  Remboursement,
  DirectionTache,
  RemarqueEmployee,
  KommoReponseEmploye,
  Reservation,
  ReservationOption,
  ReservationTarif,
  TransfertTaxeModificationRequest,
  Verification,
} from "@/lib/types";
import {
  MODE_TO_PAIEMENT_STATUT_KEY,
  prospectStagnant,
  remboursementImpact,
  reservationsActives,
  reservationsVendues,
  resaTotalMontant,
  sharedActivityAlerts,
  SharedActivityAlert,
} from "@/lib/resa";
import { localDateStr } from "@/lib/dates";
import { deaccent } from "@/lib/deaccent";
import { normPhone } from "@/lib/duplicates";
import { planifierFusion, type FicheFusion } from "@/lib/fusionProspect";
import { CLIENT_STATUTS, CONFIRME_AILLEURS, PROSPECT_STATUTS, STATUT_COLORS } from "@/lib/constants";
import ClientDetail from "@/components/ClientDetail";
import DashboardView from "@/components/DashboardView";
import DoublonProspectBadge from "@/components/DoublonProspectBadge";
import SessionSentinelle from "@/components/SessionSentinelle";
import GlobalSearch from "@/components/GlobalSearch";
import PipelineView from "@/components/PipelineView";
import ProspectSummaryModal from "@/components/ProspectSummaryModal";
import SoldePayeConfirmModal from "@/components/SoldePayeConfirmModal";
import ChangePasswordButton from "@/components/ChangePasswordButton";
import QuickAddClient from "@/components/QuickAddClient";
import CatalogueView from "@/components/CatalogueView";
import PacksAdminView from "@/components/PacksAdminView";
import PlanningView from "@/components/PlanningView";
import RecapMoisView from "@/components/RecapMoisView";
import SuivisView, { SUIVIS_SUBS, SuivisSub } from "@/components/SuivisView";
import ClientPreviewView from "@/components/ClientPreviewView";
import DirectionView, { DIRECTION_SUBS, DirectionSub } from "@/components/DirectionView";
import ManagerView from "@/components/ManagerView";
import HelpView from "@/components/HelpView";
import PlanningRHView from "@/components/PlanningRHView";
import GeneratorView from "@/components/GeneratorView";
import RedactionProgramView from "@/components/RedactionProgramView";
import ConfirmProvider, { useConfirm } from "@/components/ConfirmProvider";
import ToastProvider, { useToast } from "@/components/ToastProvider";
import Spinner from "@/components/Spinner";
import AppelReminders from "@/components/AppelReminders";
import BilletRappels from "@/components/BilletRappels";
import BilletEnvoiRappels from "@/components/BilletEnvoiRappels";
import PaypalPaiementRappel from "@/components/PaypalPaiementRappel";
import AnnulationHossamAlert from "@/components/AnnulationHossamAlert";
import CongeDemandeAlert from "@/components/CongeDemandeAlert";
import NouveauClientConfirmeAlert from "@/components/NouveauClientConfirmeAlert";
import BusEscalationCenter from "@/components/BusEscalationCenter";
import JourEscalationCenter from "@/components/JourEscalationCenter";
import AssouanVerificationCenter from "@/components/AssouanVerificationCenter";
import AcompteAlerteCenter from "@/components/AcompteAlerteCenter";
import RemarqueEmployeeCenter from "@/components/RemarqueEmployeeCenter";
import PersonalNudgeAlert from "@/components/PersonalNudgeAlert";
import LuisAssistant from "@/components/LuisAssistant";
import RecapHebdoAssistant from "@/components/RecapHebdoAssistant";
import {
  IconBook,
  IconCalendar,
  IconChart,
  IconChecklist,
  IconClipboard,
  IconEye,
  IconHelp,
  IconHome,
  IconMenu,
  IconShield,
  IconSparkles,
  IconStar,
  IconTarget,
  IconUsers,
  OutilEnConstruction,
} from "@/components/appShell/AppShellIcons";
import { fmtDate } from "@/lib/appShellNav";

type Mode =
  | "dashboard"
  | "team"
  | "prospects"
  | "catalogue"
  | "suivis"
  | "planning"
  | "preview"
  | "help"
  | "direction"
  | "manager"
  | "rh"
  | "generateur"
  | "recap";

const MODE_VALUES: Mode[] = [
  "dashboard",
  "team",
  "prospects",
  "catalogue",
  "suivis",
  "planning",
  "preview",
  "help",
  "direction",
  "manager",
  "rh",
  "generateur",
  "recap",
];

// Mis en pause le 31/08/2026 à la demande de Mélanie — remettre à true pour
// réactiver. Le composant et son câblage restent intacts, juste pas monté.
const NOUVEAU_CLIENT_CONFIRME_ALERT_ACTIVE = false;

// Sous-menu "Prospects" dans la sidebar (même principe que Suivis) : une
// entrée par étape de la pipeline Kommo, plus "Toutes les étapes" (vue
// kanban complète) et "Client perdu" pour surveiller les pertes.
// Traduction arabe des deux entrées fixes seulement — les étapes de la
// pipeline Kommo (PROSPECT_STATUTS) sont des libellés métier arbitraires
// définis côté Kommo, pas traduits ici pour ne pas introduire un décalage
// avec le vrai nom de l'étape.
const PROSPECTS_SUBS_AR: Record<string, string> = {
  toutes: "كل المراحل",
  "Client perdu": "عميل مفقود",
};
const PROSPECTS_SUBS = [
  { key: "toutes", label: "Toutes les étapes" },
  ...PROSPECT_STATUTS.map((s) => ({ key: s, label: s })),
  { key: "Client perdu", label: "Client perdu" },
] as const;
type ProspectsSub = (typeof PROSPECTS_SUBS)[number]["key"];

const MANAGER_SUBS = [
  { key: "attente", label: "En attente" },
  { key: "equipe", label: "Gestion équipe" },
  { key: "suivi", label: "Suivi clients" },
  { key: "stats", label: "Statistiques" },
] as const;
type ManagerSub = (typeof MANAGER_SUBS)[number]["key"];


// Générateur de programme et Aperçu client sont encore en construction —
// réservés à la Direction pour l'instant, l'équipe voit ce message à la
// place tant que ce n'est pas prêt. Basé sur effectiveIsDirection (donc
// respecte le sélecteur "Aperçu vu par") : sur "La mienne", la Direction
// garde accès à tout ; sur "Vue équipe"/"Vue manager"/"Vue Bode", ce
// message s'affiche comme pour un vrai compte équipe.
const PLANNING_SUBS = [
  { key: "aujourdhui", label: "Aujourd'hui", labelAr: "اليوم" },
  { key: "demain", label: "Demain", labelAr: "غدًا" },
  { key: "calendrier", label: "Calendrier", labelAr: "التقويم" },
  { key: "par_activite", label: "Calendrier par activité", labelAr: "التقويم حسب النشاط" },
] as const;
type PlanningSub = (typeof PLANNING_SUBS)[number]["key"];

const HELP_SUBS = [
  { key: "hotels", label: "Localisation des hôtels", labelAr: "مواقع الفنادق" },
  { key: "taxes", label: "Taxes de transfert", labelAr: "رسوم النقل" },
  { key: "promos", label: "Codes promo", labelAr: "أكواد الخصم" },
  { key: "cartes_cadeaux", label: "Cartes cadeaux", labelAr: "بطاقات الهدايا" },
  { key: "arbre", label: "Arbre d'aide", labelAr: "شجرة المساعدة" },
] as const;
type HelpSub = (typeof HELP_SUBS)[number]["key"];

// labelAr : traduction arabe affichée en plus (petit, sous/à côté du
// libellé français) pour l'équipe Égypte (Hossam, Bodé) — voir
// `arabicMode` plus bas, dérivé de leur nav_masque.
const TABS: { key: Mode; label: string; labelAr: string; icon: () => React.ReactElement }[] = [
  { key: "dashboard", label: "Tableau de bord", labelAr: "لوحة التحكم", icon: IconHome },
  { key: "team", label: "Clients", labelAr: "العملاء", icon: IconUsers },
  { key: "prospects", label: "Prospects", labelAr: "العملاء المحتملون", icon: IconTarget },
  { key: "catalogue", label: "Catalogue", labelAr: "الكتالوج", icon: IconBook },
  { key: "suivis", label: "Suivis", labelAr: "المتابعات", icon: IconChecklist },
  { key: "planning", label: "Réservations", labelAr: "الحجوزات", icon: IconCalendar },
  { key: "recap", label: "Récap du mois", labelAr: "ملخص الشهر", icon: IconChart },
  { key: "rh", label: "Planning équipe", labelAr: "جدول الفريق", icon: IconClipboard },
  { key: "generateur", label: "Générateur de programme", labelAr: "منشئ البرنامج", icon: IconSparkles },
  { key: "preview", label: "Aperçu client", labelAr: "معاينة العميل", icon: IconEye },
  { key: "help", label: "HELP", labelAr: "مساعدة", icon: IconHelp },
  { key: "direction", label: "Direction", labelAr: "الإدارة", icon: IconShield },
  { key: "manager", label: "Manager", labelAr: "المدير", icon: IconStar },
];

export default function AppShell({
  userEmail,
  userId,
  role,
  prenom,
  navMasque,
  suivisVisibles,
}: {
  userEmail: string;
  userId: string;
  role: "direction" | "equipe";
  prenom: string;
  navMasque: string[];
  suivisVisibles: string[] | null;
}) {
  return (
    <ToastProvider>
      <ConfirmProvider>
        <AppShellInner
          userEmail={userEmail}
          userId={userId}
          role={role}
          prenom={prenom}
          navMasque={navMasque}
          suivisVisibles={suivisVisibles}
        />
      </ConfirmProvider>
    </ToastProvider>
  );
}

function AppShellInner({
  userEmail,
  userId,
  role,
  prenom,
  navMasque,
  suivisVisibles,
}: {
  userEmail: string;
  userId: string;
  role: "direction" | "equipe";
  prenom: string;
  navMasque: string[];
  suivisVisibles: string[] | null;
}) {
  const isDirection = role === "direction";
  // La rubrique Manager (activités en attente de validation, etc.) est
  // réservée à Sylvie — la Direction n'y accède plus automatiquement
  // depuis "la mienne" (sa vue perso), seulement via le sélecteur "Vue
  // manager"/"Vue Hossam" ci-dessous, pour ne pas la mélanger à son
  // quotidien Direction.
  const isManagerParRole = prenom.trim().toLowerCase() === "sylvie";
  // Simulateur de vue pour la Direction, pour prévisualiser/former sans
  // changer de compte — ne restreint jamais un vrai accès équipe :
  // isDirection reste utilisé tel quel pour les fetch de données sensibles.
  // "bode"/"hossam" n'ont pas encore de permissions propres dans l'appli
  // (Hossam a le même rôle Direction que Mélanie) : "hossam" = vue
  // Direction complète (Manager inclus, comme avant ce changement), à
  // affiner plus tard si ses permissions divergent. Les autres membres de
  // l'équipe (Justine, Laura...) et Sylvie sont représentés individuellement
  // ci-dessous, via leur vrai profil (email), pas des clés génériques.
  const [viewAs, setViewAs] = useState<string>("moi");
  // Menu plein écran mobile (<md) — donne accès à toutes les rubriques
  // (Prospects, Catalogue, Suivis, Direction...) au-delà des 4 raccourcis
  // fixes en bas, ouvert via le bouton "Menu" en bas à gauche (demande de
  // Mélanie, 2026-09-19 — l'accès complet manquait depuis leur ajout).
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const confirm = useConfirm();
  const toast = useToast();
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();

  const [mode, setMode] = useState<Mode>("dashboard");
  const [suivisSub, setSuivisSub] = useState<SuivisSub>("j1");
  // Garde de navigation de Luis (LuisAssistant.tsx) : au 3e rappel sans quota
  // fait, impossible de quitter l'écran cible correspondant (sidebar
  // uniquement — même logique que PersonalNudgeAlert, mais ici ça empêche
  // plutôt que ça propose) tant que le quota du jour n'est pas atteint ou
  // que l'échappatoire "Urgence en cours" n'est pas activée. Deux quotas
  // indépendants depuis le 2026-11-30 (vérifs de dossier ET relances
  // prospects, Justine en faisant beaucoup moins que Sylvie) — "verif"
  // verrouille sur Suivis > Vérification de dossier, "relance" sur
  // Prospects > Toutes ; jamais les deux cibles à la fois, donc un seul
  // type actif suffit à représenter l'état (null = aucune garde).
  const [luisGardeType, setLuisGardeType] = useState<"verif" | "relance" | null>(null);
  const [planningSub, setPlanningSub] = useState<PlanningSub>("calendrier");
  const [directionSub, setDirectionSub] = useState<DirectionSub>("dashboard");
  // Sections Direction dépliées dans la barre latérale (façon pages/
  // sous-pages Notion) — un Set plutôt qu'une seule clé pour permettre à
  // terme plusieurs sections dépliées à la fois, sans tout redéplier quand
  // on en ouvre une nouvelle.
  const [expandedDirectionKeys, setExpandedDirectionKeys] = useState<Set<string>>(new Set());
  const [helpSub, setHelpSub] = useState<HelpSub>("hotels");
  const [generateurSub, setGenerateurSub] = useState<"redaction" | "generation">("redaction");
  const [rdvAutoOpenClientId, setRdvAutoOpenClientId] = useState<string | null>(null);
  const [focusReservationId, setFocusReservationId] = useState<string | null>(null);
  const [billetAutoOpenId, setBilletAutoOpenId] = useState<string | null>(null);
  const [activityAutoOpenClientId, setActivityAutoOpenClientId] = useState<string | null>(null);
  const [sectionAutoOpen, setSectionAutoOpen] = useState<{
    clientId: string;
    section: "Activités" | "Suivi" | "Paiements";
  } | null>(null);
  const [prospectsSub, setProspectsSub] = useState<ProspectsSub>("toutes");
  const [managerSub, setManagerSub] = useState<ManagerSub>("attente");
  const [clients, setClients] = useState<Client[]>([]);
  const [catalogue, setCatalogue] = useState<CatalogueItem[]>([]);
  // marge_pct vit dans catalogue_activites_marge (migration 0230, RLS
  // direction-only) depuis que select("*") sur catalogue_activites
  // l'exposait à toute l'équipe. Map activite_id -> marge_pct, mergée dans
  // catalogueWithMarges ci-dessous ; reste vide (donc marge_pct=0 partout)
  // pour un compte non-direction, la policy RLS ne renvoyant alors aucune
  // ligne.
  const [catalogueMarges, setCatalogueMarges] = useState<Record<string, number>>({});
  const [packs, setPacks] = useState<Pack[]>([]);
  const [catalogueSubView, setCatalogueSubView] = useState<"activites" | "packs">("activites");
  const [loaded, setLoaded] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [prospectSummaryId, setProspectSummaryId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [clientListExpanded, setClientListExpanded] = useState(false);
  // Liste/Pipeline est un toggle par onglet : Clients démarre en Liste,
  // Prospects démarre en Pipeline (vue Kommo par défaut) — chacun garde son
  // propre choix ensuite si l'utilisateur bascule.
  const [teamViewByMode, setTeamViewByMode] = useState<{
    team: "liste" | "pipeline";
    prospects: "liste" | "pipeline";
  }>({ team: "liste", prospects: "pipeline" });
  const teamView = mode === "prospects" ? teamViewByMode.prospects : teamViewByMode.team;
  const setTeamView = (v: "liste" | "pipeline") =>
    setTeamViewByMode((prev) => ({ ...prev, [mode === "prospects" ? "prospects" : "team"]: v }));
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [allReservations, setAllReservations] = useState<Reservation[]>([]);
  const [allCoutsMap, setAllCoutsMap] = useState<Record<string, number>>({});
  // Ligne cochée "vérifiée" dans Direction > Comptabilité > Bénéfices —
  // demande de Mélanie, 2026-10-29.
  const [allCoutsVerifieMap, setAllCoutsVerifieMap] = useState<Record<string, boolean>>({});
  const [allResaOptions, setAllResaOptions] = useState<Record<string, ReservationOption[]>>({});
  const [planningLoaded, setPlanningLoaded] = useState(false);
  const [allRemboursements, setAllRemboursements] = useState<Remboursement[]>([]);
  const [allDemandesSite, setAllDemandesSite] = useState<DemandeReservation[]>([]);
  const [directionTaches, setDirectionTaches] = useState<DirectionTache[]>([]);
  const [allPaiementsEtapes, setAllPaiementsEtapes] = useState<PaiementEtape[]>([]);
  const [allPaiementsPrevus, setAllPaiementsPrevus] = useState<PaiementPrevu[]>([]);
  // Tous les circuits multi-hôtels, groupés par client — permet au
  // Dashboard de ne pas signaler "Hôtel manquant" à tort pour un client qui
  // a bien un circuit renseigné (voir infosManquantesAuto/DashboardView) :
  // avant ça, seule la fiche client individuelle avait cette info.
  const [allClientHotels, setAllClientHotels] = useState<Record<string, ClientHotel[]>>({});
  const [allVerifications, setAllVerifications] = useState<Verification[]>([]);
  const [paypalPaiements, setPaypalPaiements] = useState<PaypalPaiement[]>([]);
  const [catalogueModificationRequests, setCatalogueModificationRequests] = useState<
    CatalogueModificationRequest[]
  >([]);
  const [transfertTaxeModificationRequests, setTransfertTaxeModificationRequests] = useState<
    TransfertTaxeModificationRequest[]
  >([]);
  // Rapportés par les Centers (mêmes composants que les popups bloquantes
  // bus/jour/Assouan) via onPendingChange — pour la cloche de la rubrique
  // Manager, sans refaire les requêtes en double.
  const [busEscalationsPending, setBusEscalationsPending] = useState<BusEscalation[]>([]);
  const [jourEscalationsPending, setJourEscalationsPending] = useState<JourEscalation[]>([]);
  const [assouanVerificationsPending, setAssouanVerificationsPending] = useState<AssouanVerification[]>(
    []
  );
  const [acompteAlertesPending, setAcompteAlertesPending] = useState<AcompteAlerte[]>([]);
  const [suivisLoaded, setSuivisLoaded] = useState(false);
  const [modifsLoaded, setModifsLoaded] = useState(false);
  const [remarquesEmploye, setRemarquesEmploye] = useState<RemarqueEmployee[]>([]);
  const [kommoReponsesEmploye, setKommoReponsesEmploye] = useState<KommoReponseEmploye[]>([]);
  // Dernière réponse Kommo (WhatsApp/Instagram) de CE compte, tous clients
  // confondus — indépendant de kommoReponsesEmploye ci-dessus (chargé
  // seulement en ouvrant Manager, donc jamais disponible pour une simple
  // employée). Sert uniquement au rappel personnel "relances" : sans ça, une
  // employée qui répond activement aux prospects sur Kommo/WhatsApp sans
  // jamais cliquer "Relancé aujourd'hui" dans le CRM se voyait reprocher à
  // tort de n'avoir "fait aucune relance depuis X jours" alors que la file
  // d'attente "prospects à relancer" (elle) considère bien ces réponses
  // Kommo comme une vraie relance (voir prospectRelanceUrgente, resa.ts).
  const [dernierePersonalReponseKommo, setDernierePersonalReponseKommo] = useState<string | null>(null);
  useEffect(() => {
    if (!userId) return;
    (async () => {
      const { data } = await supabase
        .from("kommo_reponses_employe")
        .select("reponse_at")
        .eq("employe_id", userId)
        .order("reponse_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      setDernierePersonalReponseKommo((data as { reponse_at: string } | null)?.reponse_at ?? null);
    })();
  }, [userId, supabase]);
  const [remarquesLoaded, setRemarquesLoaded] = useState(false);
  const [teamProfiles, setTeamProfiles] = useState<Profile[]>([]);
  // Options du simulateur "Aperçu vu par" — une entrée par vraie personne
  // (via son profil/email), pas des clés génériques : Justine/Laura/etc.
  // apparaissent individuellement, et Sylvie (rôle Manager) est repérée par
  // son prénom plutôt que par une clé "manager" à part.
  const sylvieProfile = teamProfiles.find((p) => p.prenom.trim().toLowerCase() === "sylvie");
  const sylvieViewKey = sylvieProfile?.id ?? "manager";
  // Hossam a le rôle Direction (accès marges/CA), mais une navigation
  // restreinte comme Bodé (équipe Égypte) — son profil n'apparaît donc pas
  // dans autresEquipeProfiles (filtré sur role === "equipe"), on va le
  // chercher à part pour la simulation "Vue Hossam" ci-dessous.
  const hossamProfile = teamProfiles.find((p) => p.prenom.trim().toLowerCase() === "hossam");
  const autresEquipeProfiles = teamProfiles.filter(
    (p) => p.role === "equipe" && p.prenom.trim().toLowerCase() !== "sylvie"
  );
  const viewAsOptions = [
    { key: "moi", label: "La mienne" },
    ...autresEquipeProfiles.map((p) => ({
      key: p.id,
      label: `Vue ${p.prenom.trim() || p.email.split("@")[0]}`,
    })),
    { key: sylvieViewKey, label: "Vue Sylvie" },
    { key: "hossam", label: "Vue Hossam" },
  ];
  const effectiveIsDirection = isDirection && (viewAs === "moi" || viewAs === "hossam");
  // Manager (activités en attente, etc.) retiré pour Hossam à sa demande —
  // seule Sylvie (via sylvieViewKey) et "la mienne" pour Mélanie y donnent
  // accès désormais.
  const effectiveIsManager = viewAs === "moi" ? isManagerParRole : viewAs === sylvieViewKey;
  // Quand "Aperçu vu par" pointe vers une vraie personne (Justine, Laura,
  // Sylvie, Hossam...), le nom affiché (ex. le "Bonjour" du tableau de
  // bord) et les horaires perso du Planning ("Ta semaine") doivent
  // refléter CETTE personne, pas Mélanie — sinon la simulation ne sert à
  // rien pour ces écrans-là. Les actions d'écriture restent sous le vrai
  // compte. "hossam" ne matche jamais un id de profil (clé fixe), d'où le
  // repli explicite sur hossamProfile — sans ça, simulatedProfile restait
  // undefined et le "Bonjour" retombait sur le vrai compte connecté
  // (Mélanie), pas sur Hossam.
  const simulatedProfile =
    viewAs === "hossam" ? hossamProfile : teamProfiles.find((p) => p.id === viewAs);
  const effectiveUserEmail = simulatedProfile?.email ?? userEmail;
  const effectiveUserId = simulatedProfile?.id ?? userId;
  const effectivePrenom = simulatedProfile?.prenom || (viewAs === "moi" ? prenom : "");
  // Navigation restreinte effective : le vrai compte connecté (navMasque/
  // suivisVisibles, passés par page.tsx) sur "moi", ou celle de la
  // personne simulée sinon (simulatedProfile résout déjà Hossam via
  // hossamProfile, voir plus haut). Ne restreint jamais la Direction
  // "pour de vrai" (isDirection && "moi") : seule la simulation applique
  // une restriction à Mélanie.
  const activePermsProfile = viewAs === "moi" ? null : simulatedProfile;
  const effectiveNavMasque = viewAs === "moi" ? navMasque : (activePermsProfile?.nav_masque ?? []);
  const effectiveSuivisVisibles =
    viewAs === "moi" ? suivisVisibles : (activePermsProfile?.suivis_visibles ?? null);
  // Équipe Égypte (Hossam, Bodé) uniquement — sert de signal pour afficher
  // la traduction arabe en plus du libellé français dans toute la sidebar
  // (onglets + sous-onglets). Ne plus se baser sur "nav_masque non vide" :
  // Sylvie/Laura/Justine ont aussi un nav_masque (['recap']) pour une tout
  // autre raison, ce qui leur affichait l'arabe par erreur.
  const arabicMode = ["hossam", "bodé", "bode"].includes(effectivePrenom.trim().toLowerCase());
  // Téléchargement des passeports depuis Suivis > Réservations, réservé à
  // Bodé et Hossam (demande de Mélanie, 2026-09-20) — même liste que
  // arabicMode aujourd'hui mais volontairement une constante à part : ce
  // droit-ci ne doit pas suivre silencieusement un futur ajout à l'équipe
  // Égypte qui ne concernerait que la traduction arabe.
  const PASSEPORT_DOWNLOAD_PRENOMS = ["bode", "bodé", "hossam"];
  const effectiveCanDownloadPasseport = PASSEPORT_DOWNLOAD_PRENOMS.includes(
    effectivePrenom.trim().toLowerCase()
  );
  // Générateur de programme > Rédaction seule (pas Génération auto, qui
  // propose des activités que personne n'a choisies) — Sylvie l'avait déjà
  // via effectiveIsManager, étendu à Justine et Laura à la demande de
  // Mélanie (2026-09-19), puis à Audray (2026-12-14), puis à Laly dès son
  // arrivée (2026-12-31) : une conseillère rédige ses programmes elle-même
  // dès le premier jour. Volontairement indépendant d'effectiveIsManager :
  // ce dernier gouverne aussi l'onglet "Manager" (validation d'activités,
  // etc.), qui ne doit pas s'ouvrir pour Justine/Laura/Audray/Laly juste
  // pour ça.
  const REDACTION_SEULE_PRENOMS = ["sylvie", "justine", "laura", "audray", "laly"];
  const effectiveCanRedactionSeule = REDACTION_SEULE_PRENOMS.includes(
    effectivePrenom.trim().toLowerCase()
  );
  // Luis (le rappel qui verrouille la navigation après 3 relances/
  // vérifications de dossier manquées, voir LuisAssistant.tsx) ne dépend
  // que du rôle — jamais de la personne. Exception pour Audray à la
  // demande de Mélanie (2026-12-14), étendue à Laly à son arrivée
  // (2026-12-31) : on enlève ce blocage pour elles deux, sans toucher au
  // reste de l'équipe "equipe".
  const LUIS_EXCLU_PRENOMS = ["audray", "laly"];
  const effectiveLuisActif =
    !isDirection && !LUIS_EXCLU_PRENOMS.includes(effectivePrenom.trim().toLowerCase());
  // "Récap du mois" vit sous Direction > Récap du mois pour Mélanie (pas en
  // onglet de premier niveau), mais reste un vrai onglet pour Hossam/Bodé.
  // On distingue via navMasque (vide) plutôt que le prénom : seule Mélanie
  // a le rôle Direction ET une navigation non restreinte — Hossam a aussi
  // le rôle Direction mais un navMasque non vide (voir migration 0092).
  const hideRecapTopLevel = viewAs === "moi" && isDirection && navMasque.length === 0;
  const [teamPlanningShifts, setTeamPlanningShifts] = useState<PlanningShift[]>([]);
  const [teamConges, setTeamConges] = useState<Conge[]>([]);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [catalogueTarifs, setCatalogueTarifs] = useState<Record<string, CatalogueTarif[]>>({});
  const [transfertTarifs, setTransfertTarifs] = useState<Record<string, CatalogueTransfertTarif[]>>(
    {}
  );
  const [catalogueOptions, setCatalogueOptions] = useState<Record<string, CatalogueOption[]>>({});
  const [catalogueFaq, setCatalogueFaq] = useState<Record<string, CatalogueFaq[]>>({});
  const [catalogueJours, setCatalogueJours] = useState<Record<string, CatalogueJour[]>>({});
  const [allResaTarifs, setAllResaTarifs] = useState<Record<string, ReservationTarif[]>>({});
  const [sharedAlerts, setSharedAlerts] = useState<SharedActivityAlert[]>([]);
  const [showSharedAlertPopup, setShowSharedAlertPopup] = useState(false);
  // Chargement initial en échec : affiché franchement, avec un bouton pour
  // réessayer, plutôt qu'une liste vide qui ressemble à une base vide.
  const [erreurChargement, setErreurChargement] = useState<string | null>(null);
  const rechargerDonneesRef = useRef<() => void>(() => {});

  useEffect(() => {
    // Le chargement initial pouvait échouer en silence : fetchAllRows
    // lève sur erreur (401 pendant une rotation de jeton entre onglets,
    // coupure réseau), la promesse était rejetée sans être rattrapée, et
    // l'écran affichait « Aucun client » sur une base pleine, sans message
    // ni moyen de réessayer (vécu le 2026-12-27). On réessaie deux fois —
    // le temps qu'un autre onglet finisse de rafraîchir le jeton — puis on
    // le dit franchement.
    let annule = false;
    const charger = async (essai = 0): Promise<void> => {
      try {
      const [
        { data, error },
        { data: cat, error: catError },
        { data: catMarges },
        { data: catTarifs },
        { data: transfertTarifsData },
        { data: catOptions },
        { data: catFaq },
        { data: catJours },
        { data: packsData },
        { data: profs },
        { data: shifts },
        { data: paypal },
        { data: verifs },
        { data: conges },
      ] = await Promise.all([
        fetchAllRows<Client>(supabase, "clients", "*", "created_at", false),
        supabase
          .from("catalogue_activites")
          .select("*")
          .order("ordre", { ascending: true }),
        // Vide (donc marge_pct=0 partout ailleurs) pour un compte équipe —
        // la policy RLS "direction select marge" ne renvoie rien.
        supabase.from("catalogue_activites_marge").select("*"),
        supabase.from("catalogue_tarifs").select("*"),
        supabase.from("transfert_tarifs").select("*").order("ordre", { ascending: true }),
        supabase.from("catalogue_options").select("*"),
        supabase.from("catalogue_faq").select("*").order("created_at", { ascending: true }),
        supabase.from("catalogue_jours").select("*").order("ordre", { ascending: true }),
        supabase.from("packs").select("*").order("ordre", { ascending: true }),
        supabase.from("profiles").select("*"),
        supabase.from("planning_shifts").select("*"),
        // Chargé sans attendre l'ouverture de Suivis : le pop-up de rappel
        // (PaypalPaiementRappel) doit pouvoir se déclencher quel que soit
        // l'onglet ouvert, comme les autres rappels (billets, appels...).
        supabase.from("paypal_paiements").select("*").order("paypal_recu_le", { ascending: false }),
        // Chargé sans attendre l'ouverture d'une fiche : sert au rappel
        // personnel de vérification des dossiers (PersonalNudgeAlert).
        supabase.from("verifications").select("*"),
        // Sert à CongeDemandeAlert (notif direction dès qu'une demande de
        // congé arrive) — chargé sans attendre l'ouverture du Planning.
        supabase.from("conges").select("*"),
      ]);
      setPacks((packsData as Pack[]) || []);
      setTeamProfiles((profs as Profile[]) || []);
      setTeamPlanningShifts((shifts as PlanningShift[]) || []);
      setPaypalPaiements((paypal as PaypalPaiement[]) || []);
      setAllVerifications((verifs as Verification[]) || []);
      setTeamConges((conges as Conge[]) || []);
      if (!error && data) {
        setClients(data as Client[]);
        if (data.length && !selectedId) setSelectedId(data[0].id);
      }
      if (!catError && cat) setCatalogue(cat as CatalogueItem[]);
      if (catMarges) {
        const margesMap: Record<string, number> = {};
        (catMarges as { activite_id: string; marge_pct: number }[]).forEach((m) => {
          margesMap[m.activite_id] = m.marge_pct;
        });
        setCatalogueMarges(margesMap);
      }
      const groupedCatTarifs: Record<string, CatalogueTarif[]> = {};
      ((catTarifs as CatalogueTarif[]) || []).forEach((t) => {
        groupedCatTarifs[t.catalogue_item_id] = [...(groupedCatTarifs[t.catalogue_item_id] || []), t];
      });
      setCatalogueTarifs(groupedCatTarifs);
      const groupedTransfertTarifs: Record<string, CatalogueTransfertTarif[]> = {};
      ((transfertTarifsData as CatalogueTransfertTarif[]) || []).forEach((t) => {
        groupedTransfertTarifs[t.catalogue_item_id] = [
          ...(groupedTransfertTarifs[t.catalogue_item_id] || []),
          t,
        ];
      });
      setTransfertTarifs(groupedTransfertTarifs);
      const groupedCatOptions: Record<string, CatalogueOption[]> = {};
      ((catOptions as CatalogueOption[]) || []).forEach((o) => {
        groupedCatOptions[o.catalogue_item_id] = [...(groupedCatOptions[o.catalogue_item_id] || []), o];
      });
      setCatalogueOptions(groupedCatOptions);
      const groupedFaq: Record<string, CatalogueFaq[]> = {};
      ((catFaq as CatalogueFaq[]) || []).forEach((f) => {
        groupedFaq[f.catalogue_item_id] = [...(groupedFaq[f.catalogue_item_id] || []), f];
      });
      setCatalogueFaq(groupedFaq);
      const groupedJours: Record<string, CatalogueJour[]> = {};
      ((catJours as CatalogueJour[]) || []).forEach((j) => {
        groupedJours[j.catalogue_item_id] = [...(groupedJours[j.catalogue_item_id] || []), j];
      });
      setCatalogueJours(groupedJours);
      setLoaded(true);
        if (!annule) setErreurChargement(null);
      } catch (e) {
        if (annule) return;
        if (essai < 2) {
          await new Promise((r) => setTimeout(r, 1200 * (essai + 1)));
          if (!annule) await charger(essai + 1);
          return;
        }
        setErreurChargement(e instanceof Error ? e.message : String(e));
        setLoaded(true);
      }
    };
    void charger();
    rechargerDonneesRef.current = () => {
      setErreurChargement(null);
      void charger();
    };
    return () => {
      annule = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Lien direct vers une page (ex. https://.../#catalogue) — lu une seule
  // fois, après le chargement initial, pour ouvrir directement la bonne vue
  // (y compris à l'ouverture dans un nouvel onglet). L'effet de restriction
  // ci-dessous repasse en dashboard si la vue est masquée pour ce profil :
  // c'est volontaire, le lien direct ne doit pas contourner nav_masque.
  useEffect(() => {
    if (!loaded) return;
    const hash = window.location.hash.replace(/^#/, "");
    if ((MODE_VALUES as string[]).includes(hash)) setMode(hash as Mode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);

  // Signal de présence pour le rapport Manager > Gestion équipe ("dernière
  // activité") — pas à chaque action (trop de writes), juste tant que
  // l'appli reste ouverte dans un onglet actif.
  useEffect(() => {
    if (!userId) return;
    const ping = () => {
      if (document.visibilityState !== "visible") return;
      supabase.from("profiles").update({ derniere_activite_le: new Date().toISOString() }).eq("id", userId);
    };
    ping();
    const id = setInterval(ping, 5 * 60 * 1000);
    return () => clearInterval(id);
  }, [userId, supabase]);

  // Activités partagées (speedboat semi-privé, mini-bus) pas encore
  // remplies dans les 7 prochains jours — requête dédiée et légère (pas le
  // fetch complet de "reservations", inutile de charger toute la table
  // juste pour ce contrôle qui peut se déclencher avant même que l'onglet
  // Réservations ait été ouvert).
  // Une seule "dernière fois affiché" en localStorage (pas un créneau
  // matin/après-midi fixe) — le popup revient à l'ouverture de session
  // (rien affiché encore → réaffiche tout de suite), puis à nouveau environ
  // 2h30 après la dernière fois qu'il a été refermé, qu'importe l'heure
  // exacte à laquelle l'employée a commencé son shift.
  const SHARED_ALERT_KEY = "adr_shared_alert_last_shown";
  const SHARED_ALERT_GAP_MS = 2.5 * 60 * 60 * 1000;

  const fetchSharedAlerts = useCallback(async () => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayStr = localDateStr(today);
    const end = new Date(today);
    end.setDate(end.getDate() + 7);
    const endStr = localDateStr(end);
    const { data } = await supabase
      .from("reservations")
      .select("*")
      .gte("date_debut", todayStr)
      .lte("date_debut", endStr);
    const alerts = sharedActivityAlerts(clients, (data as Reservation[]) || [], todayStr, endStr);
    setSharedAlerts(alerts);
    if (alerts.length > 0) setShowSharedAlertPopup(true);
  }, [supabase, clients]);

  useEffect(() => {
    if (!loaded) return;
    const checkDue = () => {
      const lastShown = Number(window.localStorage.getItem(SHARED_ALERT_KEY) || 0);
      if (Date.now() - lastShown < SHARED_ALERT_GAP_MS) return;
      fetchSharedAlerts();
    };
    checkDue();
    const id = setInterval(checkDue, 15 * 60 * 1000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, fetchSharedAlerts]);

  const dismissSharedAlertPopup = () => {
    window.localStorage.setItem(SHARED_ALERT_KEY, String(Date.now()));
    setShowSharedAlertPopup(false);
  };

  useEffect(() => {
    if (
      mode !== "planning" &&
      mode !== "suivis" &&
      mode !== "direction" &&
      mode !== "manager" &&
      mode !== "dashboard" &&
      mode !== "catalogue" &&
      mode !== "recap"
    )
      return;
    // Direction shows revenue/margin data — don't even fetch it into the
    // browser for team members who don't have the Direction role.
    if (mode === "direction" && !isDirection) return;
    // Un échec ici laissait les drapeaux "déjà chargé" à false pour
    // toujours : le tableau de bord tournait indéfiniment sur son spinner,
    // sans message. C'est ce qui s'est passé le 2026-12-27 quand une
    // requête partait en 400. On relaie désormais l'erreur à l'écran, et
    // les drapeaux passent quand même à true pour ne pas relancer la même
    // requête en boucle derrière un spinner.
    (async () => {
      try {
      // Chaque bloc a son propre drapeau "déjà chargé" — sans ça, revenir
      // sur Réservations/Suivis/Direction/Dashboard/Catalogue relançait la
      // requête sur TOUTE la table reservations (+ options/tarifs) à chaque
      // fois, ce qui rendait la navigation de plus en plus lente à mesure
      // que le nombre de réservations grandissait. Les mutations passent
      // déjà par les setters locaux (updateReservationById etc.), donc les
      // données restent à jour sans refetch.
      if (!planningLoaded) {
        // fetchAllRows partout ici (pas de simple .select("*")/.in()) : au-delà
        // de 1000 lignes un .select("*") est silencieusement tronqué par
        // PostgREST (voir fetchAllRows), et un .in() avec autant d'ids que de
        // réservations (800+) dépasse la longueur d'URL acceptée et renvoie
        // une erreur 400 silencieuse — reservation_options/tarifs/couts
        // retombaient alors sur {} pour TOUT LE MONDE, pas seulement au-delà
        // du seuil (vécu : options manquantes du total "RDV paiements" de
        // Clémentine ROBIN, 990€ affichés au lieu de 1065€).
        const { data: list } = await fetchAllRows<Reservation>(supabase, "reservations", "*", "created_at", true);
        setAllReservations(list);
        const [{ data: opts }, { data: tarifs }] = await Promise.all([
          fetchAllRows<ReservationOption>(supabase, "reservation_options", "*", "id", true),
          fetchAllRows<ReservationTarif>(supabase, "reservation_tarifs", "*", "id", true),
        ]);
        const grouped: Record<string, ReservationOption[]> = {};
        opts.forEach((o) => {
          grouped[o.reservation_id] = [...(grouped[o.reservation_id] || []), o];
        });
        setAllResaOptions(grouped);
        const groupedTarifs: Record<string, ReservationTarif[]> = {};
        tarifs.forEach((t) => {
          groupedTarifs[t.reservation_id] = [...(groupedTarifs[t.reservation_id] || []), t];
        });
        setAllResaTarifs(groupedTarifs);

        // Coûts réels : réservés à la Direction en base (table à part + RLS),
        // jamais fetchés dans le navigateur d'un compte équipe.
        if (isDirection) {
          const { data: couts } = await fetchAllRows<{
            reservation_id: string;
            cout_reel: number;
            verifie: boolean;
          }>(supabase, "reservation_couts", "*", "reservation_id", true);
          const map: Record<string, number> = {};
          const verifieMap: Record<string, boolean> = {};
          couts.forEach((c) => {
            map[c.reservation_id] = c.cout_reel;
            verifieMap[c.reservation_id] = c.verifie;
          });
          setAllCoutsMap(map);
          setAllCoutsVerifieMap(verifieMap);
        } else {
          setAllCoutsMap({});
          setAllCoutsVerifieMap({});
        }
        const { data: etapes } = await supabase.from("paiements_etapes").select("*");
        setAllPaiementsEtapes((etapes as PaiementEtape[]) || []);
        const { data: prevus } = await supabase.from("paiements_prevus").select("*");
        setAllPaiementsPrevus((prevus as PaiementPrevu[]) || []);
        const { data: hotels } = await supabase.from("client_hotels").select("*");
        const groupedHotels: Record<string, ClientHotel[]> = {};
        ((hotels as ClientHotel[]) || []).forEach((h) => {
          groupedHotels[h.client_id] = [...(groupedHotels[h.client_id] || []), h];
        });
        setAllClientHotels(groupedHotels);

        setPlanningLoaded(true);
      }

      if ((mode === "suivis" || mode === "direction") && !suivisLoaded) {
        const { data: rembs } = await supabase.from("remboursements").select("*");
        setAllRemboursements((rembs as Remboursement[]) || []);
        const { data: demandesSite } = await supabase
          .from("demandes_reservation")
          .select("*")
          .order("created_at", { ascending: false });
        setAllDemandesSite((demandesSite as DemandeReservation[]) || []);
        const { data: taches } = await supabase
          .from("direction_taches")
          .select("*")
          .order("created_at", { ascending: true });
        setDirectionTaches((taches as DirectionTache[]) || []);
        setSuivisLoaded(true);
      }

      if ((mode === "suivis" || mode === "direction") && !modifsLoaded) {
        const { data: modifs } = await supabase.from("catalogue_modification_requests").select("*");
        setCatalogueModificationRequests((modifs as CatalogueModificationRequest[]) || []);
        const { data: taxeModifs } = await supabase
          .from("transfert_taxe_modification_requests")
          .select("*");
        setTransfertTaxeModificationRequests((taxeModifs as TransfertTaxeModificationRequest[]) || []);
        setModifsLoaded(true);
      }

      if (mode === "manager" && !remarquesLoaded) {
        const { data: remarques } = await supabase
          .from("remarques_employe")
          .select("*")
          .order("created_at", { ascending: false });
        setRemarquesEmploye((remarques as RemarqueEmployee[]) || []);
        // Fenêtre de 60 jours seulement : suffisant pour une moyenne
        // représentative, sans faire grossir indéfiniment le fetch au fil
        // des mois (voir cron /api/cron/kommo-response-times).
        const cutoff = new Date();
        cutoff.setDate(cutoff.getDate() - 60);
        const { data: kommoReponses } = await supabase
          .from("kommo_reponses_employe")
          .select("*")
          .gte("reponse_at", cutoff.toISOString());
        setKommoReponsesEmploye((kommoReponses as KommoReponseEmploye[]) || []);
        setRemarquesLoaded(true);
      }
      } catch (e) {
        setErreurChargement(e instanceof Error ? e.message : String(e));
        setPlanningLoaded(true);
        setSuivisLoaded(true);
        setModifsLoaded(true);
        setRemarquesLoaded(true);
      }
    })();
  }, [mode, supabase, isDirection, planningLoaded, suivisLoaded, modifsLoaded, remarquesLoaded]);

  useEffect(() => {
    if (!effectiveIsDirection && mode === "direction") setMode("dashboard");
    if (!effectiveIsManager && mode === "manager") setMode("dashboard");
    if (effectiveNavMasque.includes(mode)) setMode("dashboard");
    if (mode === "recap" && hideRecapTopLevel) setMode("dashboard");
  }, [effectiveIsDirection, effectiveIsManager, effectiveNavMasque, hideRecapTopLevel, mode]);

  // Équipe Égypte : si le sous-onglet Suivis courant n'est plus autorisé
  // (changement de "Aperçu vu par", ou premier chargement d'un compte
  // restreint), on retombe sur le premier sous-onglet encore visible.
  useEffect(() => {
    if (effectiveSuivisVisibles && !effectiveSuivisVisibles.includes(suivisSub)) {
      const fallback = SUIVIS_SUBS.find((s) => effectiveSuivisVisibles.includes(s.key));
      if (fallback) setSuivisSub(fallback.key);
    }
  }, [effectiveSuivisVisibles, suivisSub]);

  // Comptes "en attente" par catégorie (autorisations, clients confirmés
  // Kommo non pris en charge, activités en Brouillon, doublons, prospects
  // stagnants) — répartis en badges par sous-menu Manager ci-dessous. Les
  // demandes de modification de tarifs (catalogue/taxes) sont volontairement
  // pas comptées ici : elles concernent uniquement la Direction et restent
  // dans l'onglet Direction (voir ManagerView.tsx).
  const managerAutorisationsCount =
    busEscalationsPending.length +
    jourEscalationsPending.length +
    assouanVerificationsPending.length +
    acompteAlertesPending.length;
  // Mémoïsés : ces 5 scans tournaient sur les listes ENTIÈRES (clients,
  // réservations, catalogue) à chaque rendu d'AppShell — y compris pendant
  // qu'on tape dans "+ Nouvelle activité" ou qu'une fiche client s'ouvre,
  // deux moments où AppShell re-render très souvent. Avec ~1150 clients et
  // ~400+ réservations, ce coût grossit avec l'activité de l'agence et
  // ralentissait tout le reste — jamais recalculés que si les listes
  // sources ont vraiment changé.
  const managerClientsCount = useMemo(() => clients.filter((c) => c.confirmation_a_traiter).length, [clients]);
  const managerActivitesCount = useMemo(
    () => allReservations.filter((r) => r.statut_resa === "Brouillon").length,
    [allReservations]
  );
  const managerCatalogueBrouillonCount = useMemo(() => catalogue.filter((a) => !a.valide).length, [catalogue]);
  const managerDoublonsCount = useMemo(
    () => clients.filter((c) => c.doublon_possible_id && !c.doublon_traite).length,
    [clients]
  );
  const managerProspectsStagnantsCount = useMemo(() => clients.filter(prospectStagnant).length, [clients]);
  // Badges par sous-menu (pas un total global) : "Gestion équipe" n'a pas
  // de badge, rien à traiter en urgence de ce côté.
  const managerSubCounts: Record<ManagerSub, number> = {
    attente:
      managerAutorisationsCount + managerClientsCount + managerActivitesCount + managerCatalogueBrouillonCount,
    equipe: 0,
    suivi: managerDoublonsCount + managerProspectsStagnantsCount,
    stats: 0,
  };

  const activeStatuts =
    mode === "prospects"
      ? prospectsSub === "toutes"
        // "Client perdu" en plus des étapes actives : sans lui, aucune
        // colonne du Kanban ne permettait de faire glisser un prospect
        // stagnant vers ce statut — seul Kommo pouvait le déclencher
        // automatiquement, aucun moyen manuel n'existait dans l'app.
        // CONFIRME_AILLEURS n'appartient volontairement ni à
        // PROSPECT_STATUTS ni à CLIENT_STATUTS (constants.ts) : sans cet
        // ajout, une fiche dans ce statut n'apparaît dans AUCUN onglet et
        // sa fiche reste blanche quand on l'ouvre — invisible au lieu
        // d'être simplement sortie des listes actives.
        ? [...PROSPECT_STATUTS, "Client perdu", CONFIRME_AILLEURS]
        : [prospectsSub]
      : CLIENT_STATUTS;
  // Mémoïsé sur [clients, mode, prospectsSub] plutôt que sur activeStatuts
  // (un nouveau tableau littéral à chaque rendu, qui aurait annulé le
  // bénéfice du useMemo) — même besoin que managerClientsCount ci-dessus :
  // ce filtre tourne sur les ~1150 clients à chaque rendu, y compris pendant
  // la frappe dans la recherche.
  const scoped = useMemo(
    () => clients.filter((c) => activeStatuts.includes(c.statut)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [clients, mode, prospectsSub]
  );
  const allTags = useMemo(() => Array.from(new Set(scoped.flatMap((c) => c.tags || []))).sort(), [scoped]);
  // deaccent(query) sorti de la boucle de filtre : recalculé une fois par
  // rendu au lieu d'une fois par client (normalize NFD + regex répété
  // ~1150 fois par frappe sinon).
  const deaccentedQuery = useMemo(() => deaccent(query.toLowerCase()), [query]);
  // La recherche ne portait que sur le nom : une carte prospect restée
  // nommée "Lead #25248470" (le nom par défaut de Kommo) était donc
  // introuvable, y compris en tapant le numéro de la cliente — la
  // conseillère ne pouvait même pas l'ouvrir pour la supprimer (relevé
  // par Mélanie le 2026-12-26). On cherche aussi par téléphone, pseudo
  // Instagram et numéro de lead Kommo. Les chiffres tapés sont comparés
  // aux chiffres du numéro, pour que "0633647380" trouve "+33633647380".
  const chiffresQuery = useMemo(() => query.replace(/\D/g, ""), [query]);
  const filtered = useMemo(
    () =>
      scoped
        .filter((c) => {
          if (!deaccentedQuery) return true;
          if (deaccent((c.nom || "").toLowerCase()).includes(deaccentedQuery)) return true;
          for (const p of [c.pseudo_contact, c.pseudo_contact_2, c.pseudo_contact_secondaire]) {
            if (p && deaccent(p.toLowerCase()).includes(deaccentedQuery)) return true;
          }
          if (chiffresQuery.length >= 4) {
            for (const t of [c.telephone, c.telephone_2]) {
              if (t && normPhone(t).includes(chiffresQuery)) return true;
            }
            if (String(c.kommo_lead_id || "").includes(chiffresQuery)) return true;
          }
          return false;
        })
        .filter((c) => !tagFilter || (c.tags || []).includes(tagFilter)),
    [scoped, deaccentedQuery, chiffresQuery, tagFilter]
  );
  const selected = useMemo(() => clients.find((c) => c.id === selectedId) || null, [clients, selectedId]);

  const openClient = (id: string) => {
    const c = clients.find((cl) => cl.id === id);
    setMode(c && (PROSPECT_STATUTS.includes(c.statut) || c.statut === CONFIRME_AILLEURS) ? "prospects" : "team");
    setProspectsSub("toutes");
    setSelectedId(id);
  };

  const openRdvPaiements = (clientId?: string) => {
    setMode("suivis");
    setSuivisSub("rdv");
    if (clientId) setRdvAutoOpenClientId(clientId);
  };

  // "remb" n'a plus d'entrée dans le sous-menu Suivi — accessible
  // uniquement depuis ce raccourci (dashboard).
  const openRemboursements = () => {
    setMode("suivis");
    setSuivisSub("remb");
  };

  // Depuis le dashboard, "+ Nouvelle activité" : rattacher directement à un
  // client déjà existant sans devoir d'abord chercher/ouvrir sa fiche puis
  // cliquer "Ajouter une activité" — ouvre la fiche avec le pas-à-pas guidé
  // déjà lancé.
  const openClientForNewActivity = (clientId: string) => {
    openClient(clientId);
    setActivityAutoOpenClientId(clientId);
  };

  // Idem, pour "Annuler une activité" (ouvre la section Activités, pour
  // qu'elle choisisse laquelle) et "Ajouter un remboursement/avoir" (ouvre
  // la section Suivi) depuis le dashboard.
  const openClientForCancelActivity = (clientId: string) => {
    openClient(clientId);
    setSectionAutoOpen({ clientId, section: "Activités" });
  };
  const openClientForRemboursement = (clientId: string) => {
    openClient(clientId);
    setSectionAutoOpen({ clientId, section: "Suivi" });
  };

  // Depuis "Paiements du jour" (DashboardView) : ouvrir directement la
  // section Paiements du dossier plutôt que de laisser l'employée la
  // rechercher elle-même une fois la fiche ouverte.
  const openClientForPaiements = (clientId: string) => {
    openClient(clientId);
    setSectionAutoOpen({ clientId, section: "Paiements" });
  };

  const openPickupsChambres = () => {
    setMode("suivis");
    setSuivisSub("j1");
  };

  const openNumerosChambre = () => {
    setMode("suivis");
    setSuivisSub("chambres");
  };

  const openAuRevoir = () => {
    setMode("suivis");
    setSuivisSub("aurevoir");
  };

  const openAvisClients = () => {
    setMode("suivis");
    setSuivisSub("avis");
  };

  const openProspectsARelancer = () => {
    setMode("prospects");
    setProspectsSub("toutes");
  };

  const openBilletsAvion = () => {
    setMode("suivis");
    setSuivisSub("billets");
  };

  const openPaypalPaiements = () => {
    setMode("suivis");
    setSuivisSub("paypal");
  };

  // Depuis la fiche détail d'un billet (Suivis > Billets d'avion), ouvre
  // l'activité liée dans Réservations > Calendrier par activité, avec un
  // "Retour" qui ramène pile sur cette même fiche billet (pas juste sur la
  // liste) — voir ActivityDetailModal (PlanningView.tsx).
  const openReservationFromBillet = (reservationId: string) => {
    setFocusReservationId(reservationId);
    setPlanningSub("par_activite");
    setMode("planning");
  };

  const backFromReservationFocus = () => {
    const id = focusReservationId;
    setFocusReservationId(null);
    setMode("suivis");
    setSuivisSub("billets");
    setBilletAutoOpenId(id);
  };

  // Gardés par client (id -> ...) et non par un seul ref partagé : sinon,
  // changer de client pendant qu'une sauvegarde/retry est encore en vol pour
  // le précédent fait fusionner les modifications des deux clients dans le
  // même patch et l'envoie sur le mauvais id.
  const saveTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const pendingPatches = useRef<Record<string, Partial<Client>>>({});
  const retryTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const errorToastShown = useRef<Record<string, boolean>>({});

  // Un patch mis en file par queuePatch mais pas encore flushSave (debounce
  // de 600ms, voir plus bas) n'a jamais été envoyé à Supabase tant qu'il est
  // là — un rechargement/fermeture pile à ce moment-là le perd en silence,
  // sans jamais avoir touché la base (vécu : Amina et Lucy, hôtel/dates/
  // voyageurs/paiement disparus, seuls le nom et les activités — écrits
  // immédiatement ailleurs, pas par ce mécanisme — avaient survécu). Ne
  // répare rien après coup, mais empêche que ça se reproduise : demande de
  // Mélanie, 2026-12-13.
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      const enAttente = Object.values(pendingPatches.current).some(
        (patch) => patch && Object.keys(patch).length > 0
      );
      if (enAttente || saveState === "saving") {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [saveState]);

  // Répercute un changement de statut fait dans le CRM vers le lead Kommo
  // correspondant (écriture CRM → Kommo) — best-effort, en tâche de fond :
  // un échec réseau ici ne doit jamais bloquer/annuler l'action dans le CRM.
  const pushStatutToKommo = (leadId: number | null, statut: string, nom?: string) => {
    if (!leadId) return;
    fetch("/api/kommo/push-status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ leadId, statut, nom }),
    }).catch(() => {});
  };

  const flushSave = useCallback(
    async (id: string, attempt = 0) => {
      const patch = pendingPatches.current[id];
      if (!patch || Object.keys(patch).length === 0) return;
      setSaveState("saving");
      const { error } = await supabase.from("clients").update(patch).eq("id", id);

      if (!error) {
        // Only clear the fields we actually just sent — the user may have
        // kept typing (and queuing more changes) while this request was in flight.
        const current = pendingPatches.current[id];
        if (current) {
          Object.keys(patch).forEach((k) => delete (current as Record<string, unknown>)[k]);
        }
        setSaveState("saved");
        errorToastShown.current[id] = false;
        setTimeout(() => setSaveState("idle"), 1000);
        return;
      }

      // Keep the patch queued (never drop unsaved changes) and retry.
      // A silently-expired auth session is the most common real-world cause
      // here — the UI still looks "connecté" but requests 401 until the
      // token is refreshed — so force a refresh before retrying.
      setSaveState("error");
      if (!errorToastShown.current[id]) {
        toast("Échec de l'enregistrement — nouvelle tentative en cours…");
        errorToastShown.current[id] = true;
      }
      if (attempt === 0) {
        await supabase.auth.refreshSession();
      }
      const delay = Math.min(2000 * 2 ** attempt, 15000);
      if (retryTimers.current[id]) clearTimeout(retryTimers.current[id]);
      retryTimers.current[id] = setTimeout(() => flushSave(id, attempt + 1), delay);
    },
    [supabase, toast]
  );

  // Enregistrement optimiste + différé, avec reprise automatique en cas
  // d'échec (voir flushSave ci-dessus) — partagé par tous les points d'écriture
  // sur un client (updateSelected pour la fiche ouverte, updateClientById
  // pour tous les autres : création, Pipeline, cascade d'annulation...).
  // Avant ce partage, seul updateSelected en bénéficiait ; updateClientById
  // écrivait en un seul essai et perdait silencieusement la saisie en cas
  // d'incident réseau/Supabase transitoire (vécu : un numéro de téléphone
  // saisi à la création d'un prospect, disparu après un "Échec de
  // l'enregistrement" sans reprise).
  const queuePatch = useCallback(
    (id: string, patch: Partial<Client>) => {
      setClients((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
      pendingPatches.current[id] = { ...pendingPatches.current[id], ...patch };
      if (saveTimers.current[id]) clearTimeout(saveTimers.current[id]);
      if (retryTimers.current[id]) clearTimeout(retryTimers.current[id]);
      saveTimers.current[id] = setTimeout(() => flushSave(id), 600);
    },
    [flushSave]
  );

  const updateSelected = (patch: Partial<Client>) => {
    if (!selected) return;
    const id = selected.id;
    if (patch.statut && patch.statut !== selected.statut) {
      pushStatutToKommo(selected.kommo_lead_id, patch.statut, patch.nom ?? selected.nom);
    }
    queuePatch(id, patch);
  };

  // Rafraîchissement automatique de tous les onglets, toutes les 25s, pour
  // voir les nouveautés entrantes (nouveau prospect Kommo, activité ajoutée
  // par une collègue, remarque, remboursement, demande de modification
  // catalogue...) sans avoir à recharger la page manuellement — jusqu'ici
  // chaque section n'était chargée qu'une fois (à l'ouverture, ou à la
  // première visite de cet onglet). On ne refetch que ce qui a déjà été
  // chargé au moins une fois (mêmes drapeaux planningLoaded/suivisLoaded/
  // modifsLoaded/remarquesLoaded que le chargement initial), pour ne pas
  // aller chercher des données qu'un onglet jamais ouvert n'utilise pas.
  //
  // Pour les clients uniquement : une modification tapée à l'écran passe
  // par un enregistrement optimiste + différé (jusqu'à ~15s en cas d'erreur
  // réseau, voir flushSave/pendingPatches ci-dessus) — un rafraîchissement
  // en plein milieu écraserait ce brouillon local pas encore confirmé en
  // base. On réapplique donc par-dessus la donnée fraîche toute modif
  // encore en attente pour ce client. Les autres entités (catalogue,
  // réservations, etc.) s'enregistrent en direct (pas de différé), donc un
  // simple remplacement complet est sans risque pour elles.
  const refreshAll = useCallback(
    async (flags: {
      planningLoaded: boolean;
      suivisLoaded: boolean;
      modifsLoaded: boolean;
      remarquesLoaded: boolean;
      isDirection: boolean;
    }) => {
      if (document.visibilityState !== "visible") return;

      const [
        { data: freshClients },
        { data: cat },
        { data: catMarges },
        { data: catTarifs },
        { data: transfertTarifsData },
        { data: catOptions },
        { data: catFaq },
        { data: catJours },
        { data: packsData },
        { data: profs },
        { data: shifts },
        { data: paypal },
        { data: verifs },
        { data: conges },
      ] = await Promise.all([
        fetchAllRows<Client>(supabase, "clients", "*", "created_at", false),
        supabase.from("catalogue_activites").select("*").order("ordre", { ascending: true }),
        supabase.from("catalogue_activites_marge").select("*"),
        supabase.from("catalogue_tarifs").select("*"),
        supabase.from("transfert_tarifs").select("*").order("ordre", { ascending: true }),
        supabase.from("catalogue_options").select("*"),
        supabase.from("catalogue_faq").select("*").order("created_at", { ascending: true }),
        supabase.from("catalogue_jours").select("*").order("ordre", { ascending: true }),
        supabase.from("packs").select("*").order("ordre", { ascending: true }),
        supabase.from("profiles").select("*"),
        supabase.from("planning_shifts").select("*"),
        supabase.from("paypal_paiements").select("*").order("paypal_recu_le", { ascending: false }),
        supabase.from("verifications").select("*"),
        supabase.from("conges").select("*"),
      ]);
      setPacks((packsData as Pack[]) || []);

      if (freshClients) {
        const list = (freshClients as Client[]).map((c) =>
          pendingPatches.current[c.id] ? { ...c, ...pendingPatches.current[c.id] } : c
        );
        // Même protection que allReservations juste plus bas : ce SELECT
        // tourne sur le même minuteur 25s indépendant — un client tout
        // juste créé (addClient fait un setClients optimiste juste après
        // l'insert Supabase) peut ne pas encore apparaître dans `list` si
        // la requête est partie juste avant. Sans ce filet, il disparaît
        // quelques secondes de la liste et l'employée peut recliquer
        // "Ajouter", créant un vrai doublon en base.
        const nowClients = Date.now();
        setClients((prev) => {
          const fetchedIds = new Set(list.map((c) => c.id));
          const recentLocalOnly = prev.filter((c) => {
            if (fetchedIds.has(c.id)) return false;
            const createdAt = c.created_at ? new Date(c.created_at).getTime() : 0;
            return nowClients - createdAt < 60000;
          });
          return [...list, ...recentLocalOnly];
        });
      }
      if (cat) setCatalogue(cat as CatalogueItem[]);
      if (catMarges) {
        const margesMap: Record<string, number> = {};
        (catMarges as { activite_id: string; marge_pct: number }[]).forEach((m) => {
          margesMap[m.activite_id] = m.marge_pct;
        });
        setCatalogueMarges(margesMap);
      }
      const groupedCatTarifs: Record<string, CatalogueTarif[]> = {};
      ((catTarifs as CatalogueTarif[]) || []).forEach((t) => {
        groupedCatTarifs[t.catalogue_item_id] = [...(groupedCatTarifs[t.catalogue_item_id] || []), t];
      });
      setCatalogueTarifs(groupedCatTarifs);
      const groupedTransfertTarifs: Record<string, CatalogueTransfertTarif[]> = {};
      ((transfertTarifsData as CatalogueTransfertTarif[]) || []).forEach((t) => {
        groupedTransfertTarifs[t.catalogue_item_id] = [
          ...(groupedTransfertTarifs[t.catalogue_item_id] || []),
          t,
        ];
      });
      setTransfertTarifs(groupedTransfertTarifs);
      const groupedCatOptions: Record<string, CatalogueOption[]> = {};
      ((catOptions as CatalogueOption[]) || []).forEach((o) => {
        groupedCatOptions[o.catalogue_item_id] = [...(groupedCatOptions[o.catalogue_item_id] || []), o];
      });
      setCatalogueOptions(groupedCatOptions);
      const groupedFaq: Record<string, CatalogueFaq[]> = {};
      ((catFaq as CatalogueFaq[]) || []).forEach((f) => {
        groupedFaq[f.catalogue_item_id] = [...(groupedFaq[f.catalogue_item_id] || []), f];
      });
      setCatalogueFaq(groupedFaq);
      const groupedJours: Record<string, CatalogueJour[]> = {};
      ((catJours as CatalogueJour[]) || []).forEach((j) => {
        groupedJours[j.catalogue_item_id] = [...(groupedJours[j.catalogue_item_id] || []), j];
      });
      setCatalogueJours(groupedJours);
      setTeamProfiles((profs as Profile[]) || []);
      setTeamPlanningShifts((shifts as PlanningShift[]) || []);
      setPaypalPaiements((paypal as PaypalPaiement[]) || []);
      setAllVerifications((verifs as Verification[]) || []);
      setTeamConges((conges as Conge[]) || []);

      if (flags.planningLoaded) {
        // fetchAllRows partout ici, jamais .select("*")/.in() — même raison
        // qu'au chargement initial plus haut : au-delà de 1000 réservations
        // un simple .select("*") tronque en silence, et un .in() avec
        // autant d'ids qu'il y a de réservations (800+ déjà aujourd'hui)
        // dépasse la longueur d'URL acceptée par PostgREST et échoue avec
        // une erreur 400 silencieuse — options/tarifs/couts retombaient
        // alors sur {} pour tout le monde (vécu : total "RDV paiements" de
        // Clémentine ROBIN sans ses options, 990€ au lieu de 1065€).
        const { data: list } = await fetchAllRows<Reservation>(supabase, "reservations", "*", "created_at", true);
        const nowReservations = Date.now();
        setAllReservations((prev) => {
          const fetchedIds = new Set(list.map((r) => r.id));
          // Ce SELECT tourne sur un minuteur indépendant (25s/45s) — une
          // activité tout juste ajoutée ailleurs (fiche client) entre le
          // lancement de cette requête et sa réponse n'apparaît pas encore
          // dans `list` alors qu'elle existe bel et bien en base. Sans
          // cette protection, elle disparaissait du Dashboard/Résa/
          // Direction jusqu'au prochain passage (vécu : ajout d'activité
          // qui "disparaît" ou met du temps à s'afficher). On la garde un
          // court instant plutôt que de la faire disparaître à tort ;
          // passé ce délai, son absence reflète une vraie suppression.
          const recentLocalOnly = prev.filter((r) => {
            if (fetchedIds.has(r.id)) return false;
            const createdAt = r.created_at ? new Date(r.created_at).getTime() : 0;
            return nowReservations - createdAt < 60000;
          });
          return [...list, ...recentLocalOnly];
        });
        // Table entière à chaque fois (pas scopée à `list`) : plus besoin de
        // préserver les entrées locales d'une réservation absente de `list`
        // (recentLocalOnly ci-dessus) — si elle existe déjà en base, ses
        // options/tarifs sont dans ce fetch complet ; sinon il n'y a de
        // toute façon encore rien à perdre.
        const [{ data: opts }, { data: tarifs }] = await Promise.all([
          fetchAllRows<ReservationOption>(supabase, "reservation_options", "*", "id", true),
          fetchAllRows<ReservationTarif>(supabase, "reservation_tarifs", "*", "id", true),
        ]);
        const grouped: Record<string, ReservationOption[]> = {};
        opts.forEach((o) => {
          grouped[o.reservation_id] = [...(grouped[o.reservation_id] || []), o];
        });
        const groupedTarifs: Record<string, ReservationTarif[]> = {};
        tarifs.forEach((t) => {
          groupedTarifs[t.reservation_id] = [...(groupedTarifs[t.reservation_id] || []), t];
        });
        setAllResaOptions(grouped);
        setAllResaTarifs(groupedTarifs);

        if (flags.isDirection) {
          const { data: couts } = await fetchAllRows<{
            reservation_id: string;
            cout_reel: number;
            verifie: boolean;
          }>(supabase, "reservation_couts", "*", "reservation_id", true);
          const map: Record<string, number> = {};
          const verifieMap: Record<string, boolean> = {};
          couts.forEach((c) => {
            map[c.reservation_id] = c.cout_reel;
            verifieMap[c.reservation_id] = c.verifie;
          });
          setAllCoutsMap(map);
          setAllCoutsVerifieMap(verifieMap);
        } else {
          setAllCoutsMap({});
          setAllCoutsVerifieMap({});
        }
        const { data: etapes } = await supabase.from("paiements_etapes").select("*");
        setAllPaiementsEtapes((etapes as PaiementEtape[]) || []);
        const { data: prevus } = await supabase.from("paiements_prevus").select("*");
        setAllPaiementsPrevus((prevus as PaiementPrevu[]) || []);
        const { data: hotels } = await supabase.from("client_hotels").select("*");
        const groupedHotels: Record<string, ClientHotel[]> = {};
        ((hotels as ClientHotel[]) || []).forEach((h) => {
          groupedHotels[h.client_id] = [...(groupedHotels[h.client_id] || []), h];
        });
        setAllClientHotels(groupedHotels);
      }

      if (flags.suivisLoaded) {
        const { data: rembs } = await supabase.from("remboursements").select("*");
        setAllRemboursements((rembs as Remboursement[]) || []);
        const { data: taches } = await supabase
          .from("direction_taches")
          .select("*")
          .order("created_at", { ascending: true });
        setDirectionTaches((taches as DirectionTache[]) || []);
      }

      if (flags.modifsLoaded) {
        const { data: modifs } = await supabase.from("catalogue_modification_requests").select("*");
        setCatalogueModificationRequests((modifs as CatalogueModificationRequest[]) || []);
        const { data: taxeModifs } = await supabase
          .from("transfert_taxe_modification_requests")
          .select("*");
        setTransfertTaxeModificationRequests((taxeModifs as TransfertTaxeModificationRequest[]) || []);
      }

      if (flags.remarquesLoaded) {
        const { data: remarques } = await supabase
          .from("remarques_employe")
          .select("*")
          .order("created_at", { ascending: false });
        setRemarquesEmploye((remarques as RemarqueEmployee[]) || []);
        const cutoff = new Date();
        cutoff.setDate(cutoff.getDate() - 60);
        const { data: kommoReponses } = await supabase
          .from("kommo_reponses_employe")
          .select("*")
          .gte("reponse_at", cutoff.toISOString());
        setKommoReponsesEmploye((kommoReponses as KommoReponseEmploye[]) || []);
      }
    },
    [supabase]
  );

  useEffect(() => {
    if (!loaded) return;
    // refreshAll retélécharge TOUT (clients, réservations, catalogue...) à
    // chaque tick — son coût grossit avec le nombre de clients/réservations
    // de l'agence, et retombe pile pendant qu'on tape dans "+ Nouvelle
    // activité" ou qu'une fiche s'ouvre, ce qui ralentissait les deux à la
    // longue. 45s au lieu de 25s réduit d'environ 45% la fréquence de ce
    // gros refetch, sans trop dégrader la fraîcheur entre sessions
    // concurrentes (voir CLAUDE.md sur les collisions multi-sessions).
    const id = setInterval(() => {
      // Ce refetch remplace l'état de la plupart des entités d'un coup —
      // un gros re-rendu qui, tombant pile pendant une frappe (nom de
      // client, titre d'activité personnalisé...), pouvait faire percevoir
      // l'app comme "qui rame" au pire moment. On reporte simplement ce
      // tick au prochain (45s plus tard) si le focus est sur un champ de
      // saisie au moment où le minuteur se déclenche — l'écart de fraîcheur
      // reste minime, l'interruption de frappe disparaît.
      const active = document.activeElement;
      const isTyping =
        active &&
        (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.tagName === "SELECT");
      if (isTyping) return;
      refreshAll({ planningLoaded, suivisLoaded, modifsLoaded, remarquesLoaded, isDirection });
    }, 45000);
    // refreshAll s'annule silencieusement tant que l'onglet n'est pas au
    // premier plan (document.visibilityState !== "visible", tout en haut
    // de la fonction) — pensé pour ne pas gaspiller de requêtes pendant
    // qu'un onglet est en arrière-plan. Mais sans ce rattrapage, rien ne
    // relance jamais ce refetch une fois l'onglet revenu au premier plan :
    // le minuteur de 45s continue de tourner pendant que l'onglet est
    // masqué, mais chaque tick se contente de ressortir silencieusement.
    // Un onglet resté en arrière-plan plusieurs heures (CRM ouvert pendant
    // qu'on travaille sur WhatsApp/Kommo) peut donc rester figé sur des
    // données vieilles de plusieurs heures, bien au-delà des 45s prévues —
    // vécu : bloc équipe Égypte resté faux pendant ~24h (Mélanie,
    // 2026-10-15). On force donc un refresh immédiat dès que l'onglet
    // redevient visible, sans attendre le prochain tick du minuteur.
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      refreshAll({ planningLoaded, suivisLoaded, modifsLoaded, remarquesLoaded, isDirection });
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [loaded, planningLoaded, suivisLoaded, modifsLoaded, remarquesLoaded, isDirection, refreshAll]);

  const addClient = async (quick?: {
    nom: string;
    telephone: string;
    canal: string;
    statut?: "Prospect" | "Client confirmé";
  }): Promise<Client | null> => {
    try {
      const { data, error } = await supabase
        .from("clients")
        .insert({
          ...EMPTY_CLIENT,
          ...quick,
          statut: quick?.statut || "Prospect",
          // Nom tapé à la main dès la création — jamais écrasé par un sync Kommo.
          ...(quick?.nom ? { nom_verrouille: true } : {}),
        })
        .select()
        .single();
      if (!error && data) {
        setClients((prev) => [data as Client, ...prev]);
        setSelectedId(data.id);
        // Ne pas changer de mode ici : QuickAddClient (le pop-up "+ Nouveau
        // client"/"+ Nouveau prospect") continue son propre pas-à-pas
        // (Activités, Paiements) juste après la création du nom, quelle que
        // soit la vue depuis laquelle il a été ouvert (Dashboard, Prospects,
        // Vue équipe). Changer de mode ici démontait le pop-up en plein
        // milieu du pas-à-pas dès qu'il était ouvert depuis le Dashboard
        // (mode "dashboard" → "team"), l'utilisatrice se retrouvait projetée
        // sur la fiche complète au lieu de continuer le pop-up.
        // Si un résumé de prospect était déjà ouvert, on bascule sur le
        // nouveau plutôt que de laisser l'ancien affiché en arrière-plan.
        setProspectSummaryId((cur) => (cur ? data.id : cur));
        return data as Client;
      }
      toast("Impossible de créer le client.");
      return null;
    } catch {
      toast("Impossible de créer le client.");
      return null;
    }
  };

  const duplicateAsNewStay = async (source: Client) => {
    const { data, error } = await supabase
      .from("clients")
      .insert({
        ...EMPTY_CLIENT,
        nom: source.nom,
        telephone: source.telephone,
        email: source.email,
        relation_grace_a: source.relation_grace_a,
        passeport_photos: source.passeport_photos,
        // "+ Nouveau séjour" ne sert qu'à un client qui revient pour de
        // vrai (jamais à un prospect hypothétique) — direct en "Client
        // confirmé" plutôt qu'un Prospect à reconfirmer en plus, demande de
        // Mélanie, 2026-11-11, suite au cas Mélissa Houlbert.
        statut: "Client confirmé",
        nom_verrouille: true,
      })
      .select()
      .single();
    if (!error && data) {
      setClients((prev) => [data as Client, ...prev]);
      setSelectedId(data.id);
      // Direct sur la fiche complète (Vue équipe) — plus de popup résumé
      // prospect intermédiaire à confirmer, puisque le dossier est déjà
      // créé en "Client confirmé" ci-dessus.
      setMode("team");
    } else {
      toast("Impossible de créer le nouveau séjour.");
    }
  };

  const deleteClient = async (id: string): Promise<boolean> => {
    const client = clients.find((c) => c.id === id);
    const ok = await confirm({
      title: "Supprimer ce client ?",
      message: `${client?.nom || "Ce client"} sera supprimé définitivement, avec toutes ses réservations, paiements et remboursements. Cette action est irréversible.`,
      confirmLabel: "Supprimer",
      danger: true,
    });
    if (!ok) return false;
    const next = clients.filter((c) => c.id !== id);
    setClients(next);
    if (selectedId === id) setSelectedId(next[0] ? next[0].id : null);
    const { error } = await supabase.from("clients").delete().eq("id", id);
    if (error) {
      toast("Échec de la suppression du client.");
      return false;
    }
    return true;
  };

  // Suppression groupée (sélection multiple, page Prospects) — une seule
  // confirmation pour tout le lot plutôt que d'enchaîner les popups de
  // deleteClient un par un (demande de Mélanie, 2026-12-13).
  const deleteClients = async (ids: string[]) => {
    if (ids.length === 0) return;
    const ok = await confirm({
      title: "Supprimer ces prospects ?",
      message: `Supprimer définitivement ${ids.length} prospect${ids.length > 1 ? "s" : ""} ? Cette action est irréversible.`,
      confirmLabel: "Supprimer",
      danger: true,
    });
    if (!ok) return;
    const idSet = new Set(ids);
    const next = clients.filter((c) => !idSet.has(c.id));
    setClients(next);
    if (selectedId && idSet.has(selectedId)) setSelectedId(next[0] ? next[0].id : null);
    const { error } = await supabase.from("clients").delete().in("id", ids);
    if (error) toast("Échec de la suppression d'un ou plusieurs prospects.");
  };

  // Archiver une carte prospect, à la place de la supprimer (demande de
  // Mélanie, 2026-12-26). Supprimer ne servait à rien : le lead Kommo
  // vivant sur la carte, le message suivant la recréait à l'identique.
  // Ici la carte sort des listes actives ET relâche son lead, donc le
  // prochain message retombe sur le dossier confirmé — ou crée une seule
  // carte propre s'il n'y en a pas.
  const archiverProspects = async (ids: string[]) => {
    if (ids.length === 0) return;
    const nom = ids.length === 1 ? clients.find((c) => c.id === ids[0])?.nom : null;
    const ok = await confirm({
      title: ids.length === 1 ? `Archiver « ${nom || "cette carte"} » ?` : `Archiver ${ids.length} cartes prospect ?`,
      message:
        "La carte sort des prospects et des relances, et son lead Kommo est détaché pour qu'elle ne revienne pas au prochain message. Rien n'est effacé : la conversation et l'historique restent consultables.",
      confirmLabel: "Archiver",
    });
    if (!ok) return;
    const patch = {
      statut: "Client annulé",
      kommo_lead_id: null,
      kommo_contact_id: null,
      doublon_traite: true,
    };
    const idSet = new Set(ids);
    setClients((prev) => prev.map((c) => (idSet.has(c.id) ? { ...c, ...patch } : c)));
    const { error } = await supabase.from("clients").update(patch).in("id", ids);
    if (error) toast("Échec de l'archivage d'une ou plusieurs cartes.");
    else toast(ids.length === 1 ? "Carte prospect archivée." : `${ids.length} cartes archivées.`);
  };

  const updateClientById = async (id: string, patch: Partial<Client>) => {
    const previousStatut = clients.find((c) => c.id === id)?.statut;
    if (patch.statut) {
      const current = clients.find((c) => c.id === id);
      if (current && patch.statut !== current.statut) {
        pushStatutToKommo(current.kommo_lead_id, patch.statut, patch.nom ?? current.nom);
      }
    }
    // Toute mise à jour de dernier_contact_date (une relance), au_revoir_
    // envoye_le ou avis_envoye_le trace aussi qui l'a faite — sert au
    // rappel personnel (PersonalNudgeAlert) "ça fait X jours que tu n'as
    // rien fait ici". Toujours le vrai compte connecté (userId), jamais
    // l'identité simulée par "Aperçu vu par".
    const monPrenom = () => teamProfiles.find((p) => p.id === userId)?.prenom || "";
    let finalPatch: Partial<Client> = patch;
    // Dès que le nom est modifié depuis le CRM (par une vraie personne, pas
    // par le webhook Kommo qui ne passe jamais par cette fonction), on verrouille
    // définitivement la resynchro automatique du nom — voir nomSembleComplet
    // côté webhook, remplacé par ce champ explicite pour ne plus dépendre d'une
    // heuristique sur le nombre de mots.
    if (patch.nom) {
      finalPatch = { ...finalPatch, nom_verrouille: true };
    }
    if (patch.dernier_contact_date) {
      finalPatch = { ...finalPatch, dernier_contact_par_id: userId, dernier_contact_par_nom: monPrenom() };
    }
    if (patch.au_revoir_envoye_le) {
      finalPatch = { ...finalPatch, au_revoir_envoye_par_id: userId, au_revoir_envoye_par_nom: monPrenom() };
    }
    if (patch.avis_envoye_le) {
      finalPatch = { ...finalPatch, avis_envoye_par_id: userId, avis_envoye_par_nom: monPrenom() };
    }
    queuePatch(id, finalPatch);

    // Un client annulé sans que ses activités le soient rendrait le total du
    // séjour et le calendrier incohérents — on annule donc en cascade,
    // quelle que soit la source du changement de statut (modal dédié ou
    // glisser-déposer dans le Pipeline). Idempotent : ne touche pas les
    // réservations déjà annulées (ex. déjà traitées par AnnulerClientModal).
    if (patch.statut === "Client annulé") {
      const aAnnuler = allReservations.filter((r) => r.client_id === id && r.statut_resa !== "Annulée");
      for (const r of aAnnuler) {
        await updateReservationById(r.id, {
          statut_resa: "Annulée",
          annulation_raison: r.annulation_raison || "Client annulé",
          annulation_date: r.annulation_date || localDateStr(new Date()),
        });
      }
    }

    // Les activités ajoutées pendant la négociation (client encore
    // Prospect/En négociation) restent en Brouillon — sans cette bascule, un
    // client qui passe "Client confirmé" garde des activités bloquées en
    // Brouillon indéfiniment, invisibles pour la facturation (qui ne reprend
    // que les Confirmées) alors que rien ne le signale sur la fiche client.
    if (patch.statut === "Client confirmé" && previousStatut !== "Client confirmé") {
      const aConfirmer = allReservations.filter((r) => r.client_id === id && r.statut_resa === "Brouillon");
      for (const r of aConfirmer) {
        await updateReservationById(r.id, { statut_resa: "Confirmée" });
      }
    }
  };

  // Transforme une demande venue de la vitrine en vrai dossier — jamais
  // automatique : seulement déclenché par le clic explicite "Créer le
  // dossier client" sur une ligne de src/components/suivis/DemandesSiteView.tsx.
  // Crée un client "Prospect" ordinaire (même point de départ qu'une demande
  // WhatsApp), reporte les coordonnées + un récapitulatif du panier dans ses
  // commentaires pour que l'équipe reprenne la main sans ressaisir, puis
  // ouvre directement la fiche créée.
  const creerDossierDepuisDemande = async (demande: DemandeReservation) => {
    const nouveau = await addClient({
      nom: demande.nom,
      telephone: demande.telephone,
      canal: "Autre",
    });
    if (!nouveau) return;
    const recapPanier = (demande.panier || [])
      .map(
        (l) =>
          `- ${l.nom}${l.date ? ` (${l.date})` : ""} — ${l.adultes} adulte${l.adultes > 1 ? "s" : ""}${
            l.enfants ? `, ${l.enfants} enfant(s)` : ""
          }${l.bebes ? `, ${l.bebes} bébé(s)` : ""} — ${l.prixTotal} €`
      )
      .join("\n");
    await updateClientById(nouveau.id, {
      email: demande.email,
      canal_autre: "Vitrine web",
      relation_grace_a: "Site internet",
      commentaires: [
        "Demande reçue depuis le site :",
        recapPanier,
        demande.message ? `Message du client : ${demande.message}` : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
    });
    await marquerDemandeStatut(demande.id, "traitee");
    // Pas d'appel à openClient() ici : juste après addClient(), le state
    // `clients` de ce composant n'a pas encore été re-rendu avec le nouveau
    // client (setClients() dans addClient() est asynchrone), donc
    // `clients.find(...)` dans openClient() ne le trouverait pas et
    // basculerait à tort sur "team" au lieu de "prospects". On sait déjà
    // que addClient() crée toujours un statut "Prospect" par défaut ici.
    setMode(PROSPECT_STATUTS.includes(nouveau.statut) ? "prospects" : "team");
    setProspectsSub("toutes");
    setSelectedId(nouveau.id);
  };

  const marquerDemandeStatut = async (
    id: string,
    statut: DemandeReservation["statut"]
  ) => {
    setAllDemandesSite((prev) => prev.map((d) => (d.id === id ? { ...d, statut } : d)));
    await supabase.from("demandes_reservation").update({ statut }).eq("id", id);
  };

  // Rassemble deux fiches identifiées comme doublon (voir DoublonPossibleAlert)
  // en une seule : tout ce qui est rattaché à la fiche "retirée" (réservations,
  // paiements PayPal, remboursements, incidents, vérifications...) est
  // basculé sur la fiche "gardée", puis les champs vides de la fiche gardée
  // sont complétés avec ceux de la fiche retirée — jamais l'inverse, on ne
  // veut pas écraser une info déjà saisie par l'équipe. La fiche retirée
  // n'est pas supprimée (traçabilité, réversible via "Supprimer ce client"
  // si besoin) : elle passe à "Client annulé" avec une note explicite.
  const fusionnerClients = async (idGarde: string, idRetire: string) => {
    const garde = clients.find((c) => c.id === idGarde);
    const retire = clients.find((c) => c.id === idRetire);
    if (!garde || !retire) return;

    const TABLES_CLIENT_ID = [
      "reservations",
      "remboursements",
      "incidents",
      "verifications",
      "client_hotels",
      "assouan_verifications",
      "bus_escalations",
      "jour_escalations",
      "acompte_alertes",
      "kommo_reponses_employe",
      "remarques_employe",
      "activity_log",
    ] as const;
    for (const table of TABLES_CLIENT_ID) {
      const { error } = await supabase.from(table).update({ client_id: idGarde }).eq("client_id", idRetire);
      if (error) {
        toast(`Échec de la fusion (${table}).`);
        return;
      }
    }
    const { error: errPaypal } = await supabase
      .from("paypal_paiements")
      .update({ rattache_client_id: idGarde })
      .eq("rattache_client_id", idRetire);
    if (errPaypal) {
      toast("Échec de la fusion (paiements PayPal).");
      return;
    }

    // updateClientById(idRetire, { statut: "Client annulé" }) plus bas annule
    // en cascade les réservations encore rattachées à idRetire dans l'état
    // local allReservations — sans cette mise à jour immédiate, il verrait
    // encore les réservations qu'on vient tout juste de basculer vers
    // idGarde (elles ne le sont en base, pas encore dans le state React) et
    // les annulerait par erreur alors qu'elles appartiennent désormais à la
    // fiche gardée.
    setAllReservations((prev) => prev.map((r) => (r.client_id === idRetire ? { ...r, client_id: idGarde } : r)));

    // Le plan de fusion vit dans lib/fusionProspect.ts, partagé avec le
    // script de nettoyage et le webhook : une seule règle sur ce qui se
    // recopie (contact, lien Kommo, résumé et historique de relances) et
    // ce qui ne bouge jamais (activités, paiements, statuts du dossier
    // gardé). Les champs déjà remplis côté fiche gardée sont intouchés.
    const monPrenom = teamProfiles.find((p) => p.id === userId)?.prenom || "";
    // Sens de la fusion : la fiche RETIRÉE alimente la fiche GARDÉE.
    const planAppliquer = planifierFusion(
      retire as unknown as FicheFusion,
      garde as unknown as FicheFusion,
      { auteur: monPrenom, dateStr: localDateStr(new Date()) }
    );

    // L'ordre compte : kommo_lead_id et kommo_contact_id portent un index
    // unique (migration 0027), la fiche retirée doit les relâcher avant
    // que la fiche gardée les reprenne.
    const retirePatch = planAppliquer.patchProspect as Partial<Client>;
    setClients((prev) => prev.map((c) => (c.id === idRetire ? { ...c, ...retirePatch } : c)));
    const { error: errRetire } = await supabase.from("clients").update(retirePatch).eq("id", idRetire);
    if (errRetire) {
      toast("Échec de la mise à jour de la fiche retirée.");
      return;
    }

    await updateClientById(idGarde, planAppliquer.patchClient as Partial<Client>);

    // Journal : de quoi annuler la fusion si elle s'avère fausse.
    await supabase.from("fusions_doublons").insert({
      prospect_id: idRetire,
      client_id: idGarde,
      champs_copies: planAppliquer.champsCopies,
      prospect_avant: planAppliquer.prospectAvant,
      origine: "app",
      auteur: monPrenom,
    });

    toast(`Fiches fusionnées : "${retire.nom}" a été rattaché à "${garde.nom}".`);
    await refreshAll({ planningLoaded, suivisLoaded, modifsLoaded, remarquesLoaded, isDirection });
  };

  // Rattache un paiement PayPal reçu (via IPN, voir /api/paypal/ipn) au
  // client concerné. Un paiement PayPal reçu en cours de dossier n'est pas
  // toujours l'acompte — ça peut aussi être un paiement intermédiaire en
  // cours de séjour, ou le solde : c'est l'employée qui juge et choisit le
  // type au moment de rattacher (voir le sélecteur dans PaypalPaiementRappel
  // et Suivis > Paiements PayPal).
  //
  // Règle stricte : un paiement rattaché ne doit JAMAIS écraser un acompte
  // ou un solde déjà en place — pas même avec confirmation (un clic sur le
  // mauvais client dans la liste de recherche effacerait silencieusement
  // les vraies informations, sans rien à annuler). Si l'acompte/le solde
  // est déjà renseigné, "acompte"/"solde" est refusé : l'UI ne propose déjà
  // que "étape" dans ce cas (voir PaypalPaiementRappel/PaypalPaiementRow),
  // ce blocage est la sécurité côté fonction si jamais appelé quand même.
  // "étape" n'écrase jamais rien (simple ajout d'un règlement).
  // Rattacher un paiement PayPal comme "solde" marque tout le séjour payé
  // (un seul solde par client) — même règle que partout ailleurs : on montre
  // d'abord ce qui va changer (voir SoldePayeConfirmModal), la garde
  // "solde déjà renseigné" juste au-dessus reste la protection contre
  // l'écrasement, ceci n'est qu'une confirmation visuelle avant d'appliquer.
  const [soldePaypalConfirm, setSoldePaypalConfirm] = useState<{
    clientId: string;
    patch: Partial<Client>;
  } | null>(null);

  // Enregistre les frais PayPal pris en charge par l'agence : la trace sur
  // le paiement (pour le total du mois) et la ligne d'étape qui les fait
  // compter comme réglés partout — fiche client, badges d'activité, bloc
  // équipe Égypte, documents (voir lib/fraisPaypal.ts).
  const offrirFraisPaypal = async (paiement: PaypalPaiement, clientId: string) => {
    const etape = await offrirFraisPaypalDb(supabase, paiement, clientId);
    if (!etape) {
      toast("Les frais n'ont pas pu être enregistrés comme offerts.");
      return;
    }
    setAllPaiementsEtapes((prev) => [...prev, etape]);
    setPaypalPaiements((prev) =>
      prev.map((p) => (p.id === paiement.id ? { ...p, frais_offerts: montantFrais(paiement) } : p))
    );
  };

  const rattacherPaypalPaiement = async (
    paiementId: string,
    clientId: string,
    type: "acompte" | "etape" | "solde" | "reprise",
    fraisOfferts = false
  ) => {
    const paiement = paypalPaiements.find((p) => p.id === paiementId);
    if (!paiement) return;
    const client = clients.find((c) => c.id === clientId);
    if (!client) return;

    if (type === "acompte") {
      // acompte_montant/acompte_valide sont posés dès qu'un montant est
      // PRÉVU (avant tout encaissement) — seul acompte_paye signale un
      // acompte réellement déjà réglé. Sans ce distinguo, rattacher un
      // PayPal pour encaisser un acompte prévu mais pas encore payé était
      // bloqué à tort ("déjà renseigné"), pour la quasi-totalité des
      // dossiers qui suivent le flux normal (montant prévu avant paiement).
      const acompteDejaPris =
        client.acompte_paye || (!!client.paiement_type && client.paiement_type !== "acompte");
      if (acompteDejaPris) {
        toast("Cet acompte est déjà réglé — impossible de l'écraser. Rattache ce paiement comme étape ou solde.");
        return;
      }
    } else if (type === "solde") {
      if (client.solde_paye) {
        toast("Le solde est déjà réglé — impossible de l'écraser. Rattache ce paiement comme étape.");
        return;
      }
    }

    const rattacheAt = new Date().toISOString();
    setPaypalPaiements((prev) =>
      prev.map((p) =>
        p.id === paiementId
          ? { ...p, rattache_client_id: clientId, rattache_par: userEmail, rattache_at: rattacheAt }
          : p
      )
    );
    const { error: errPaiement } = await supabase
      .from("paypal_paiements")
      .update({ rattache_client_id: clientId, rattache_par: userEmail, rattache_at: rattacheAt })
      .eq("id", paiementId);
    if (errPaiement) {
      toast("Échec du rattachement du paiement PayPal.");
      return;
    }

    // Avant le reste : l'agence prend les frais à sa charge. La ligne créée
    // ici compte comme réglée dans tous les calculs de reste à payer, donc
    // le séjour ne reste pas débiteur de la différence.
    if (fraisOfferts) await offrirFraisPaypal(paiement, clientId);

    if (type === "acompte") {
      // Le paiement PayPal connaît déjà le montant brut envoyé (montant) et
      // net reçu après frais (montant_net) — on retrouve directement ici ce
      // que le flux manuel ("Montant réellement reçu" + case "Oubli Entre
      // proches") doit sinon calculer à la main : montant_prevu = ce qui
      // était envoyé, acompte_montant = ce qui est réellement arrivé.
      await updateClientById(clientId, {
        paiement_type: "acompte",
        acompte_montant: paiement.montant_net,
        acompte_montant_prevu: paiement.montant,
        acompte_entre_proches_oublie: !paiement.entre_proches,
        acompte_mode: "PayPal",
        acompte_valide: true,
        acompte_paye: true,
        acompte_date_encaissement: paiement.paypal_recu_le.slice(0, 10),
        acompte_encaisse_ts: paiement.paypal_recu_le,
      });
    } else if (type === "solde") {
      const totalSejour = reservationsActives(allReservations.filter((r) => r.client_id === clientId)).reduce(
        (sum, r) => sum + resaTotalMontant(r, client, allResaOptions[r.id] || [], allResaTarifs[r.id] || []),
        0
      );
      setSoldePaypalConfirm({
        clientId,
        patch: {
          solde_paye: true,
          solde_mode: "PayPal",
          solde_montant: totalSejour,
          // Fige le montant réellement reçu (net des frais PayPal) — sinon
          // une étape ajoutée plus tard pour une tout autre activité se
          // soustrait du total figé ci-dessus et fait "disparaître" ce
          // paiement pourtant bien encaissé (vécu : Elisa Simon, 2026-10-28).
          solde_montant_recu: paiement.montant_net,
          solde_date: paiement.paypal_recu_le.slice(0, 10),
          solde_rdv_valide: true,
        },
      });
    } else if (type === "reprise") {
      // Même geste que marquerRepriseReglee (client-steps.tsx) — sans lui,
      // le paiement était bien enregistré (comme "étape") mais
      // reprise_montant/mode restaient tels quels : le bandeau "En attente
      // de règlement" continuait d'afficher un argent pourtant déjà reçu,
      // avec le risque de le redemander au client ou de le compter deux
      // fois si quelqu'un cliquait ensuite "Marquer réglé" dessus.
      const activiteLiee = allReservations.find((r) => r.id === client.reprise_activite_id);
      const note = paiement.entre_proches
        ? "Paiement PayPal rattaché — règlement de la reprise (nouvelle activité)"
        : `Paiement PayPal rattaché — règlement de la reprise (nouvelle activité), frais PayPal prélevés (${paiement.montant} € envoyés, ${paiement.montant_net} € reçus)`;
      const { error: errEtape } = await supabase.from("paiements_etapes").insert({
        client_id: clientId,
        montant: paiement.montant_net,
        mode: "PayPal",
        date: paiement.paypal_recu_le.slice(0, 10),
        note,
        activite_nom: activiteLiee?.nom_activite || "",
        montant_egp: 0,
      });
      if (errEtape) {
        toast("Le paiement a été rattaché mais l'étape n'a pas pu être enregistrée.");
        return;
      }
      const totalSejourReprise = reservationsActives(
        allReservations.filter((r) => r.client_id === clientId)
      ).reduce(
        (sum, r) => sum + resaTotalMontant(r, client, allResaOptions[r.id] || [], allResaTarifs[r.id] || []),
        0
      );
      await updateClientById(clientId, {
        reprise_montant: 0,
        reprise_mode: "",
        reprise_activite_id: null,
        reprise_activite_ids: [],
        reprise_mixte_eur: 0,
        reprise_mixte_egp: 0,
        solde_montant: totalSejourReprise,
      });
      // Même oubli que marquerRepriseRegleeGlobal : sans ça, le badge de
      // cette activité restait "à régler" malgré le paiement PayPal reçu et
      // rattaché (vécu sur Laura MULLER / Speedboat White Island).
      if (activiteLiee) {
        await updateReservationById(activiteLiee.id, { paiement_statut: "paye_paypal" });
      }
    } else {
      // Pas de champ dédié "montant prévu"/"entre proches oublié" pour une
      // étape (contrairement à l'acompte) — l'info reste au moins visible
      // dans la note plutôt que de disparaître silencieusement.
      const note = paiement.entre_proches
        ? "Paiement PayPal rattaché"
        : `Paiement PayPal rattaché — frais PayPal prélevés (${paiement.montant} € envoyés, ${paiement.montant_net} € reçus)`;
      const { error: errEtape } = await supabase.from("paiements_etapes").insert({
        client_id: clientId,
        montant: paiement.montant_net,
        mode: "PayPal",
        date: paiement.paypal_recu_le.slice(0, 10),
        note,
        activite_nom: "",
        montant_egp: 0,
      });
      if (errEtape) toast("Le paiement a été rattaché mais l'étape n'a pas pu être enregistrée.");
    }
  };

  // Retire un paiement PayPal de la liste "à rattacher" sans le rattacher à
  // un client — pour du bruit ancien qu'on ne compte plus vouloir traiter
  // (ex. nettoyage d'un gros arriéré) sans perdre l'historique du paiement
  // ni empêcher les prochains paiements PayPal d'apparaître normalement.
  const masquerPaypalPaiement = async (paiementId: string) => {
    setPaypalPaiements((prev) => prev.map((p) => (p.id === paiementId ? { ...p, masque: true } : p)));
    const { error } = await supabase.from("paypal_paiements").update({ masque: true }).eq("id", paiementId);
    if (error) toast("Échec du masquage de ce paiement PayPal.");
  };

  // Même geste que marquerRepriseReglee (client-steps.tsx), pour un endroit
  // qui n'a accès qu'à onUpdateClient et pas au contexte complet d'une
  // fiche client — voir "Paiements du jour" (PaiementsDuJourModal), qui
  // affichait une reprise réglée à une activité du jour sans jamais pouvoir
  // la faire disparaître une fois payée.
  const marquerRepriseRegleeGlobal = async (clientId: string, date: string) => {
    const client = clients.find((c) => c.id === clientId);
    if (!client) return;
    const activiteLiee = allReservations.find((r) => r.id === client.reprise_activite_id);
    const estMixte = client.reprise_mode === "Modes différents";
    const { data, error } = await supabase
      .from("paiements_etapes")
      .insert({
        client_id: clientId,
        montant: estMixte ? client.reprise_mixte_eur : client.reprise_montant,
        mode: client.reprise_mode,
        date,
        note: "Activité réservée ultérieurement — nouveau règlement du solde",
        activite_nom: activiteLiee?.nom_activite || "",
        montant_egp: estMixte ? client.reprise_mixte_egp : 0,
      })
      .select()
      .single();
    if (error) {
      toast("Impossible d'enregistrer ce règlement de reprise.");
      return;
    }
    setAllPaiementsEtapes((prev) => [...prev, data as PaiementEtape]);
    const totalSejourReprise = reservationsActives(
      allReservations.filter((r) => r.client_id === clientId)
    ).reduce(
      (sum, r) => sum + resaTotalMontant(r, client, allResaOptions[r.id] || [], allResaTarifs[r.id] || []),
      0
    );
    await updateClientById(clientId, {
      reprise_montant: 0,
      reprise_mode: "",
      reprise_activite_id: null,
      reprise_activite_ids: [],
      reprise_mixte_eur: 0,
      reprise_mixte_egp: 0,
      solde_montant: totalSejourReprise,
    });
    // Sans ça, l'argent était bien encaissé et tracé (étape de paiement
    // ci-dessus) mais le badge de CETTE activité restait "à régler" pour
    // toujours — rien dans ce flux (contrairement au solde classique, voir
    // SoldePayeConfirmModal) ne mettait à jour paiement_statut (vécu sur
    // Camille MANCHERON / Balade à cheval, demande de Mélanie, 2026-10-12).
    if (activiteLiee) {
      const key = MODE_TO_PAIEMENT_STATUT_KEY[client.reprise_mode] || "paye_eur";
      await updateReservationById(activiteLiee.id, { paiement_statut: key });
    }
  };

  // Même geste que marquerPaiementPrevuRegle (ClientDetail.tsx), pour
  // "Paiements du jour" (PaiementsDuJourModal) qui n'a accès qu'à
  // onUpdateClient et pas au contexte complet d'une fiche client — sans ça,
  // un "paiement à effectuer" noté à la main (PaiementPrevu) ne pouvait
  // jamais être marqué réglé depuis le check du soir.
  const marquerPaiementPrevuRegleGlobal = async (prevuId: string, date: string) => {
    const prevu = allPaiementsPrevus.find((p) => p.id === prevuId);
    if (!prevu) return;
    const { data, error: errEtape } = await supabase
      .from("paiements_etapes")
      .insert({
        client_id: prevu.client_id,
        montant: prevu.montant,
        mode: prevu.mode,
        date,
        note: "Paiement prévu encaissé",
        activite_nom: prevu.activite_nom || "",
        montant_egp: 0,
      })
      .select()
      .single();
    if (errEtape) {
      toast("Impossible d'enregistrer ce règlement.");
      return;
    }
    setAllPaiementsEtapes((prev) => [...prev, data as PaiementEtape]);
    const regleLe = new Date().toISOString();
    const { error: errPrevu } = await supabase
      .from("paiements_prevus")
      .update({ statut: "regle", regle_le: regleLe })
      .eq("id", prevuId);
    if (errPrevu) {
      toast("Le paiement a été enregistré mais le paiement prévu n'a pas pu être mis à jour.");
      return;
    }
    setAllPaiementsPrevus((prev) =>
      prev.map((p) => (p.id === prevuId ? { ...p, statut: "regle" as const, regle_le: regleLe } : p))
    );
  };

  // Depuis "Paiements du jour" : régler seulement l'activité du jour (une
  // étape de paiement pour son montant) et reporter le reste du solde à une
  // prochaine activité — même geste que assignerActivite (PaiementResteFlow)
  // pour le report, mais déclenchable depuis le dashboard qui n'a pas accès
  // au contexte complet d'une fiche client.
  const reporterResteAProchaineActiviteGlobal = async (
    clientId: string,
    p: {
      montant: number;
      montantEgp: number;
      mode: string;
      date: string;
      activiteId: string;
      activiteNom: string;
      prochaineActiviteId: string;
    }
  ) => {
    const { data, error } = await supabase
      .from("paiements_etapes")
      .insert({
        client_id: clientId,
        montant: p.montant,
        mode: p.mode,
        date: p.date,
        note: "Réglé à l'activité du jour — reste du solde reporté à l'activité suivante",
        activite_nom: p.activiteNom,
        montant_egp: p.montantEgp,
      })
      .select()
      .single();
    if (error) {
      toast("Impossible d'enregistrer ce règlement.");
      return;
    }
    setAllPaiementsEtapes((prev) => [...prev, data as PaiementEtape]);
    await updateClientById(clientId, {
      solde_activite_id: p.prochaineActiviteId,
      solde_rdv_heure: "",
      solde_rdv_lieu: "",
    });
    // Même oubli que marquerRepriseRegleeGlobal ci-dessus : l'activité du
    // jour est bien réglée (étape de paiement ci-dessus) mais son badge
    // restait "à régler" puisque rien ne touchait sa paiement_statut.
    await updateReservationById(p.activiteId, {
      paiement_statut: MODE_TO_PAIEMENT_STATUT_KEY[p.mode] || "paye_eur",
    });
  };

  const updateReservationById = async (id: string, patch: Partial<Reservation>) => {
    setAllReservations((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    const { error } = await supabase.from("reservations").update(patch).eq("id", id);
    if (error) toast("Échec de l'enregistrement.");
  };

  // Saisie du coût réel depuis Direction > Comptabilité > Bénéfices —
  // demande de Mélanie, 2026-10-29 : elle veut pouvoir le modifier depuis
  // cette rubrique, pas depuis la fiche client (ClientDetail.tsx a sa
  // propre updateCoutReel, séparée, pour l'onglet Activités). Une saisie
  // ici est toujours "manuel" (jamais "estime" — réservé au backfill/cron).
  const updateCoutReelDepuisDirection = async (reservationId: string, value: number) => {
    setAllCoutsMap((prev) => ({ ...prev, [reservationId]: value }));
    const { error } = await supabase
      .from("reservation_couts")
      .upsert({ reservation_id: reservationId, cout_reel: value, source: "manuel" });
    if (error) toast("Échec de l'enregistrement du coût.");
  };

  // Coche "vérifié" sur une ligne de Bénéfices, une fois que Mélanie a
  // contrôlé que le coût réel et le bénéfice affichés sont corrects —
  // demande du 2026-10-29.
  const updateCoutVerifieDepuisDirection = async (reservationId: string, verifie: boolean) => {
    setAllCoutsVerifieMap((prev) => ({ ...prev, [reservationId]: verifie }));
    const { error } = await supabase.from("reservation_couts").upsert({ reservation_id: reservationId, verifie });
    if (error) toast("Échec de l'enregistrement de la vérification.");
  };

  // Suppression simple, réservée au panneau prospect (ProspectSummaryModal)
  // — un prospect n'a normalement encore aucun solde/reprise rattaché à ses
  // activités, contrairement à deleteReservation (ClientDetail.tsx) qui
  // doit gérer ces cas. Toujours confirmée, jamais silencieuse.
  const deleteReservationSimple = async (id: string) => {
    const ok = await confirm({
      title: "Retirer cette activité ?",
      message: "Ses options seront aussi retirées. Cette action est irréversible.",
      confirmLabel: "Retirer",
      danger: true,
    });
    if (!ok) return;
    setAllReservations((prev) => prev.filter((r) => r.id !== id));
    const { error } = await supabase.from("reservations").delete().eq("id", id);
    if (error) toast("Échec de la suppression.");
  };

  const updateRemboursement = async (id: string, patch: Partial<Remboursement>) => {
    setAllRemboursements((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    const { error } = await supabase.from("remboursements").update(patch).eq("id", id);
    if (error) toast("Échec de l'enregistrement du remboursement.");
  };

  const deleteRemboursement = async (id: string) => {
    setAllRemboursements((prev) => prev.filter((r) => r.id !== id));
    const { error } = await supabase.from("remboursements").delete().eq("id", id);
    if (error) toast("Échec de la suppression du remboursement.");
  };

  const addDirectionTache = async (texte: string) => {
    const { data, error } = await supabase
      .from("direction_taches")
      .insert({ texte })
      .select()
      .single();
    if (error || !data) {
      toast("Échec de l'ajout de la tâche.");
      return;
    }
    setDirectionTaches((prev) => [...prev, data as DirectionTache]);
  };

  const updateDirectionTache = async (id: string, patch: Partial<DirectionTache>) => {
    setDirectionTaches((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));
    const { error } = await supabase.from("direction_taches").update(patch).eq("id", id);
    if (error) toast("Échec de l'enregistrement de la tâche.");
  };

  const deleteDirectionTache = async (id: string) => {
    setDirectionTaches((prev) => prev.filter((t) => t.id !== id));
    const { error } = await supabase.from("direction_taches").delete().eq("id", id);
    if (error) toast("Échec de la suppression de la tâche.");
  };

  const resolveCatalogueModificationRequest = async (id: string) => {
    setCatalogueModificationRequests((prev) =>
      prev.map((r) => (r.id === id ? { ...r, statut: "Traité" } : r))
    );
    const { error } = await supabase
      .from("catalogue_modification_requests")
      .update({ statut: "Traité" })
      .eq("id", id);
    if (error) toast("Échec de l'enregistrement.");
  };

  const resolveTransfertTaxeModificationRequest = async (id: string) => {
    setTransfertTaxeModificationRequests((prev) =>
      prev.map((r) => (r.id === id ? { ...r, statut: "Traité" } : r))
    );
    const { error } = await supabase
      .from("transfert_taxe_modification_requests")
      .update({ statut: "Traité" })
      .eq("id", id);
    if (error) toast("Échec de l'enregistrement.");
  };

  const nextCatalogueOrdre = () =>
    catalogue.length ? Math.max(...catalogue.map((a) => a.ordre ?? 0)) + 1 : 0;

  // Vue fusionnée pour les composants qui affichent/éditent la marge
  // (CatalogueView, DirectionView) : marge_pct=0 par défaut pour un compte
  // équipe (catalogueMarges reste vide, la policy RLS ne renvoyant rien),
  // sinon la valeur réelle pour la Direction — comportement visible
  // strictement identique à avant la migration 0230.
  const catalogueWithMarges = useMemo(
    () => catalogue.map((a) => ({ ...a, marge_pct: catalogueMarges[a.id] ?? 0 })),
    [catalogue, catalogueMarges]
  );

  const addCatalogueItem = async () => {
    const { data, error } = await supabase
      .from("catalogue_activites")
      .insert({ ordre: nextCatalogueOrdre() })
      .select()
      .single();
    if (!error && data) {
      setCatalogue((prev) => [...prev, data as CatalogueItem]);
    } else {
      toast("Impossible de créer l'activité.");
    }
  };

  const duplicateCatalogueItem = async (source: CatalogueItem) => {
    // marge_pct est désormais dans catalogue_activites_marge (migration
    // 0230) : jamais une colonne de catalogue_activites, donc exclue ici
    // pour ne pas faire échouer l'insert ; dupliquée séparément plus bas.
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { id, created_at, updated_at, ordre, marge_pct, ...rest } = source;
    const { data, error } = await supabase
      .from("catalogue_activites")
      .insert({ ...rest, nom: `${source.nom} (copie)`, valide: false, ordre: nextCatalogueOrdre() })
      .select()
      .single();
    if (!error && data) {
      const newItem = data as CatalogueItem;
      setCatalogue((prev) => [...prev, newItem]);
      if (marge_pct !== undefined) {
        const { data: margeData } = await supabase
          .from("catalogue_activites_marge")
          .insert({ activite_id: newItem.id, marge_pct })
          .select()
          .single();
        if (margeData) setCatalogueMarges((prev) => ({ ...prev, [newItem.id]: marge_pct }));
      }
      for (const t of catalogueTarifs[source.id] || []) {
        const { data: td } = await supabase
          .from("catalogue_tarifs")
          .insert({ catalogue_item_id: newItem.id, label: t.label, pu: t.pu })
          .select()
          .single();
        if (td) {
          setCatalogueTarifs((prev) => ({
            ...prev,
            [newItem.id]: [...(prev[newItem.id] || []), td as CatalogueTarif],
          }));
        }
      }
      for (const tt of transfertTarifs[source.id] || []) {
        const { data: ttd } = await supabase
          .from("transfert_tarifs")
          .insert({
            catalogue_item_id: newItem.id,
            zone: tt.zone,
            vehicule: tt.vehicule,
            prix: tt.prix,
            ordre: tt.ordre,
          })
          .select()
          .single();
        if (ttd) {
          setTransfertTarifs((prev) => ({
            ...prev,
            [newItem.id]: [...(prev[newItem.id] || []), ttd as CatalogueTransfertTarif],
          }));
        }
      }
      for (const o of catalogueOptions[source.id] || []) {
        const { data: od } = await supabase
          .from("catalogue_options")
          .insert({ catalogue_item_id: newItem.id, nom: o.nom, prix: o.prix, mode: o.mode })
          .select()
          .single();
        if (od) {
          setCatalogueOptions((prev) => ({
            ...prev,
            [newItem.id]: [...(prev[newItem.id] || []), od as CatalogueOption],
          }));
        }
      }
      for (const f of catalogueFaq[source.id] || []) {
        const { data: fd } = await supabase
          .from("catalogue_faq")
          .insert({ catalogue_item_id: newItem.id, question: f.question, reponse: f.reponse })
          .select()
          .single();
        if (fd) {
          setCatalogueFaq((prev) => ({
            ...prev,
            [newItem.id]: [...(prev[newItem.id] || []), fd as CatalogueFaq],
          }));
        }
      }
      for (const j of catalogueJours[source.id] || []) {
        const { data: jd } = await supabase
          .from("catalogue_jours")
          .insert({
            catalogue_item_id: newItem.id,
            titre: j.titre,
            description: j.description,
            ordre: j.ordre,
          })
          .select()
          .single();
        if (jd) {
          setCatalogueJours((prev) => ({
            ...prev,
            [newItem.id]: [...(prev[newItem.id] || []), jd as CatalogueJour],
          }));
        }
      }
    } else {
      toast("Impossible de dupliquer l'activité.");
    }
  };

  // Les champs texte du Catalogue écrivent en base à chaque frappe (value
  // contrôlée par le prop + onChange -> onUpdate), sans aucun debounce —
  // vécu concrètement : plusieurs textes retrouvés tronqués en pleine
  // phrase ("Tous les jours" -> "Tous les jor", "INTERDIT AUX ENFANTS..." ->
  // "INTE"). Cause : une écriture Supabase par lettre tapée, sans garantie
  // d'ordre d'arrivée réseau — une requête envoyée tôt (donc avec une valeur
  // encore courte) peut répondre APRÈS une requête envoyée plus tard,
  // écrasant en base la version complète par une version à mi-frappe, sans
  // aucune erreur visible puisque chaque écriture individuelle réussit.
  // On regroupe maintenant toutes les frappes rapprochées en une seule
  // écriture, envoyée 600ms après la dernière — l'état local (setCatalogue)
  // reste instantané, seule l'écriture réseau est lissée.
  const catalogueEcrituresEnAttente = useRef<Record<string, Partial<CatalogueItem>>>({});
  const catalogueMinuteries = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  // marge_pct (migration 0230) n'est plus une colonne de catalogue_activites :
  // un patch qui la contient part en écriture séparée vers
  // catalogue_activites_marge (upsert sur activite_id), protégée par sa
  // propre policy RLS direction-only. Même principe de regroupement par
  // minuterie 600ms que pour les autres champs, pour éviter les écrasements
  // en cas de frappes rapprochées sur le champ marge.
  const catalogueMargeEcrituresEnAttente = useRef<Record<string, number>>({});
  const catalogueMargeMinuteries = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const updateCatalogueItem = (id: string, patch: Partial<CatalogueItem>) => {
    const { marge_pct, ...rest } = patch;
    if (marge_pct !== undefined) {
      setCatalogueMarges((prev) => ({ ...prev, [id]: marge_pct }));
      catalogueMargeEcrituresEnAttente.current[id] = marge_pct;
      if (catalogueMargeMinuteries.current[id]) clearTimeout(catalogueMargeMinuteries.current[id]);
      catalogueMargeMinuteries.current[id] = setTimeout(async () => {
        const valeur = catalogueMargeEcrituresEnAttente.current[id];
        delete catalogueMargeEcrituresEnAttente.current[id];
        delete catalogueMargeMinuteries.current[id];
        if (valeur === undefined) return;
        const { error } = await supabase
          .from("catalogue_activites_marge")
          .upsert({ activite_id: id, marge_pct: valeur }, { onConflict: "activite_id" });
        if (error) toast("Échec de l'enregistrement.");
      }, 600);
    }
    if (Object.keys(rest).length === 0) return;
    setCatalogue((prev) => prev.map((a) => (a.id === id ? { ...a, ...rest } : a)));
    catalogueEcrituresEnAttente.current[id] = {
      ...(catalogueEcrituresEnAttente.current[id] || {}),
      ...rest,
    };
    if (catalogueMinuteries.current[id]) clearTimeout(catalogueMinuteries.current[id]);
    catalogueMinuteries.current[id] = setTimeout(async () => {
      const aEcrire = catalogueEcrituresEnAttente.current[id];
      delete catalogueEcrituresEnAttente.current[id];
      delete catalogueMinuteries.current[id];
      if (!aEcrire) return;
      const { error } = await supabase.from("catalogue_activites").update(aEcrire).eq("id", id);
      if (error) toast("Échec de l'enregistrement.");
    }, 600);
  };

  // Glisser-déposer réservé à la Direction (voir canSeeMargins côté
  // Catalogue) — déplace l'activité juste avant/après la cible dans l'ordre
  // global, qui pilote aussi bien l'affichage du Catalogue que la liste de
  // choix de l'assistant "Ajouter une activité".
  const reorderCatalogueItem = (draggedId: string, targetId: string) => {
    if (draggedId === targetId) return;
    const fromIdx = catalogue.findIndex((a) => a.id === draggedId);
    const toIdx = catalogue.findIndex((a) => a.id === targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    const list = [...catalogue];
    const [moved] = list.splice(fromIdx, 1);
    list.splice(toIdx, 0, moved);
    const reordered = list.map((a, i) => ({ ...a, ordre: i }));
    setCatalogue(reordered);
    Promise.all(
      reordered.map((a) => supabase.from("catalogue_activites").update({ ordre: a.ordre }).eq("id", a.id))
    ).then((results) => {
      if (results.some((r) => r.error)) toast("Échec de l'enregistrement du nouvel ordre.");
    });
  };

  const deleteCatalogueItem = async (id: string) => {
    const ok = await confirm({
      title: "Retirer cette activité du catalogue ?",
      message: "Elle ne sera plus proposée pour de nouvelles réservations. Les réservations déjà créées à partir de ce modèle ne sont pas affectées.",
      confirmLabel: "Retirer",
      danger: true,
    });
    if (!ok) return;
    setCatalogue((prev) => prev.filter((a) => a.id !== id));
    const { error } = await supabase.from("catalogue_activites").delete().eq("id", id);
    if (error) toast("Échec de la suppression.");
  };

  const addPack = async () => {
    const ordre = packs.length ? Math.max(...packs.map((p) => p.ordre)) + 1 : 0;
    const { data, error } = await supabase.from("packs").insert({ ordre }).select().single();
    if (!error && data) {
      setPacks((prev) => [...prev, data as Pack]);
    } else {
      toast("Impossible de créer le pack.");
    }
  };

  // Même correctif que updateCatalogueItem ci-dessus.
  const packEcrituresEnAttente = useRef<Record<string, Partial<Pack>>>({});
  const packMinuteries = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const updatePack = (id: string, patch: Partial<Pack>) => {
    setPacks((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
    packEcrituresEnAttente.current[id] = { ...(packEcrituresEnAttente.current[id] || {}), ...patch };
    if (packMinuteries.current[id]) clearTimeout(packMinuteries.current[id]);
    packMinuteries.current[id] = setTimeout(async () => {
      const aEcrire = packEcrituresEnAttente.current[id];
      delete packEcrituresEnAttente.current[id];
      delete packMinuteries.current[id];
      if (!aEcrire) return;
      const { error } = await supabase.from("packs").update(aEcrire).eq("id", id);
      if (error) toast("Échec de l'enregistrement du pack.");
    }, 600);
  };

  const deletePack = async (id: string) => {
    const ok = await confirm({
      title: "Supprimer ce pack ?",
      message: "Il ne sera plus proposé pour de nouvelles réservations. Les activités déjà créées à partir de ce pack ne sont pas affectées.",
      confirmLabel: "Supprimer",
      danger: true,
    });
    if (!ok) return;
    setPacks((prev) => prev.filter((p) => p.id !== id));
    const { error } = await supabase.from("packs").delete().eq("id", id);
    if (error) toast("Échec de la suppression.");
  };

  const addCatalogueTarif = async (catalogueItemId: string) => {
    const { data, error } = await supabase
      .from("catalogue_tarifs")
      .insert({ catalogue_item_id: catalogueItemId, label: "", pu: 0 })
      .select()
      .single();
    if (!error && data) {
      const t = data as CatalogueTarif;
      setCatalogueTarifs((prev) => ({
        ...prev,
        [catalogueItemId]: [...(prev[catalogueItemId] || []), t],
      }));
    } else {
      toast("Impossible d'ajouter ce tarif.");
    }
  };

  const updateCatalogueTarif = async (
    catalogueItemId: string,
    tarifId: string,
    patch: Partial<CatalogueTarif>
  ) => {
    setCatalogueTarifs((prev) => ({
      ...prev,
      [catalogueItemId]: (prev[catalogueItemId] || []).map((t) =>
        t.id === tarifId ? { ...t, ...patch } : t
      ),
    }));
    const { error } = await supabase.from("catalogue_tarifs").update(patch).eq("id", tarifId);
    if (error) toast("Échec de l'enregistrement.");
  };

  const deleteCatalogueTarif = async (catalogueItemId: string, tarifId: string) => {
    setCatalogueTarifs((prev) => ({
      ...prev,
      [catalogueItemId]: (prev[catalogueItemId] || []).filter((t) => t.id !== tarifId),
    }));
    const { error } = await supabase.from("catalogue_tarifs").delete().eq("id", tarifId);
    if (error) toast("Échec de la suppression.");
  };

  const addTransfertTarif = async (catalogueItemId: string) => {
    const ordre = (transfertTarifs[catalogueItemId] || []).length;
    const { data, error } = await supabase
      .from("transfert_tarifs")
      .insert({ catalogue_item_id: catalogueItemId, zone: "", vehicule: "", prix: 0, ordre })
      .select()
      .single();
    if (!error && data) {
      const t = data as CatalogueTransfertTarif;
      setTransfertTarifs((prev) => ({
        ...prev,
        [catalogueItemId]: [...(prev[catalogueItemId] || []), t],
      }));
    } else {
      toast("Impossible d'ajouter ce tarif de transfert.");
    }
  };

  const updateTransfertTarif = async (
    catalogueItemId: string,
    tarifId: string,
    patch: Partial<CatalogueTransfertTarif>
  ) => {
    setTransfertTarifs((prev) => ({
      ...prev,
      [catalogueItemId]: (prev[catalogueItemId] || []).map((t) =>
        t.id === tarifId ? { ...t, ...patch } : t
      ),
    }));
    const { error } = await supabase.from("transfert_tarifs").update(patch).eq("id", tarifId);
    if (error) toast("Échec de l'enregistrement.");
  };

  const deleteTransfertTarif = async (catalogueItemId: string, tarifId: string) => {
    setTransfertTarifs((prev) => ({
      ...prev,
      [catalogueItemId]: (prev[catalogueItemId] || []).filter((t) => t.id !== tarifId),
    }));
    const { error } = await supabase.from("transfert_tarifs").delete().eq("id", tarifId);
    if (error) toast("Échec de la suppression.");
  };

  const addCatalogueOption = async (catalogueItemId: string) => {
    const { data, error } = await supabase
      .from("catalogue_options")
      .insert({ catalogue_item_id: catalogueItemId, nom: "", prix: 0, mode: "personne" })
      .select()
      .single();
    if (!error && data) {
      const o = data as CatalogueOption;
      setCatalogueOptions((prev) => ({
        ...prev,
        [catalogueItemId]: [...(prev[catalogueItemId] || []), o],
      }));
    } else {
      toast("Impossible d'ajouter cette option.");
    }
  };

  const updateCatalogueOption = async (
    catalogueItemId: string,
    optionId: string,
    patch: Partial<CatalogueOption>
  ) => {
    setCatalogueOptions((prev) => ({
      ...prev,
      [catalogueItemId]: (prev[catalogueItemId] || []).map((o) =>
        o.id === optionId ? { ...o, ...patch } : o
      ),
    }));
    const { error } = await supabase.from("catalogue_options").update(patch).eq("id", optionId);
    if (error) toast("Échec de l'enregistrement.");
  };

  const deleteCatalogueOption = async (catalogueItemId: string, optionId: string) => {
    setCatalogueOptions((prev) => ({
      ...prev,
      [catalogueItemId]: (prev[catalogueItemId] || []).filter((o) => o.id !== optionId),
    }));
    const { error } = await supabase.from("catalogue_options").delete().eq("id", optionId);
    if (error) toast("Échec de la suppression.");
  };

  const addCatalogueFaq = async (catalogueItemId: string) => {
    const { data, error } = await supabase
      .from("catalogue_faq")
      .insert({ catalogue_item_id: catalogueItemId, question: "", reponse: "" })
      .select()
      .single();
    if (!error && data) {
      const f = data as CatalogueFaq;
      setCatalogueFaq((prev) => ({
        ...prev,
        [catalogueItemId]: [...(prev[catalogueItemId] || []), f],
      }));
    } else {
      toast("Impossible d'ajouter cette question.");
    }
  };

  const updateCatalogueFaq = async (
    catalogueItemId: string,
    faqId: string,
    patch: Partial<CatalogueFaq>
  ) => {
    setCatalogueFaq((prev) => ({
      ...prev,
      [catalogueItemId]: (prev[catalogueItemId] || []).map((f) =>
        f.id === faqId ? { ...f, ...patch } : f
      ),
    }));
    const { error } = await supabase.from("catalogue_faq").update(patch).eq("id", faqId);
    if (error) toast("Échec de l'enregistrement.");
  };

  const deleteCatalogueFaq = async (catalogueItemId: string, faqId: string) => {
    setCatalogueFaq((prev) => ({
      ...prev,
      [catalogueItemId]: (prev[catalogueItemId] || []).filter((f) => f.id !== faqId),
    }));
    const { error } = await supabase.from("catalogue_faq").delete().eq("id", faqId);
    if (error) toast("Échec de la suppression.");
  };

  const addCatalogueJour = async (catalogueItemId: string) => {
    const ordre = (catalogueJours[catalogueItemId] || []).length;
    const { data, error } = await supabase
      .from("catalogue_jours")
      .insert({ catalogue_item_id: catalogueItemId, titre: "", description: "", ordre })
      .select()
      .single();
    if (!error && data) {
      const j = data as CatalogueJour;
      setCatalogueJours((prev) => ({
        ...prev,
        [catalogueItemId]: [...(prev[catalogueItemId] || []), j],
      }));
    } else {
      toast("Impossible d'ajouter ce jour.");
    }
  };

  const updateCatalogueJour = async (
    catalogueItemId: string,
    jourId: string,
    patch: Partial<CatalogueJour>
  ) => {
    setCatalogueJours((prev) => ({
      ...prev,
      [catalogueItemId]: (prev[catalogueItemId] || []).map((j) =>
        j.id === jourId ? { ...j, ...patch } : j
      ),
    }));
    const { error } = await supabase.from("catalogue_jours").update(patch).eq("id", jourId);
    if (error) toast("Échec de l'enregistrement.");
  };

  const deleteCatalogueJour = async (catalogueItemId: string, jourId: string) => {
    setCatalogueJours((prev) => ({
      ...prev,
      [catalogueItemId]: (prev[catalogueItemId] || []).filter((j) => j.id !== jourId),
    }));
    const { error } = await supabase.from("catalogue_jours").delete().eq("id", jourId);
    if (error) toast("Échec de la suppression.");
  };

  // Échange l'ordre entre un jour et son voisin (haut/bas) — pas de
  // drag-and-drop ici, juste deux flèches, l'ordre important peu de fois.
  const moveCatalogueJour = (catalogueItemId: string, jourId: string, direction: -1 | 1) => {
    const list = [...(catalogueJours[catalogueItemId] || [])].sort((a, b) => a.ordre - b.ordre);
    const idx = list.findIndex((j) => j.id === jourId);
    const swapIdx = idx + direction;
    if (idx === -1 || swapIdx < 0 || swapIdx >= list.length) return;
    const a = list[idx];
    const b = list[swapIdx];
    updateCatalogueJour(catalogueItemId, a.id, { ordre: b.ordre });
    updateCatalogueJour(catalogueItemId, b.id, { ordre: a.ordre });
  };

  const { topVenteIds, topRentabiliteIds } = useMemo(() => {
    const byItem: Record<string, { total: number; marge: number }> = {};
    // Une activité annulée ou encore en Brouillon (prix pas finalisé) ne
    // doit jamais peser dans le classement "top ventes"/"top rentabilité"
    // du catalogue — reservationsVendues, jamais reservationsActives, pour
    // un calcul de CA/marge/vente (voir le commentaire sur cette fonction,
    // resa.ts).
    reservationsVendues(allReservations).forEach((r) => {
      if (!r.catalogue_item_id) return;
      const client = clients.find((c) => c.id === r.client_id);
      if (!client) return;
      // Une activité peut être validée isolément sur un prospect sans que
      // son dossier soit confirmé — ne doit jamais peser dans ce
      // classement (incident vécu, 2026-10-19/20).
      if (client.statut !== "Client confirmé") return;
      const total = resaTotalMontant(
        r,
        client,
        allResaOptions[r.id] || [],
        allResaTarifs[r.id] || []
      );
      const cout = Number(allCoutsMap[r.id]) || 0;
      const impacts = allRemboursements.filter((rb) => rb.activite_id === r.id).map(remboursementImpact);
      const impactCa = impacts.reduce((s, i) => s + i.ca, 0);
      const impactMarge = impacts.reduce((s, i) => s + i.marge, 0);
      if (!byItem[r.catalogue_item_id]) byItem[r.catalogue_item_id] = { total: 0, marge: 0 };
      byItem[r.catalogue_item_id].total += total + impactCa;
      byItem[r.catalogue_item_id].marge += total - cout + impactMarge;
    });
    const entries = Object.entries(byItem);
    const ventes = new Set(
      entries
        .sort((a, b) => b[1].total - a[1].total)
        .slice(0, 3)
        .map(([id]) => id)
    );
    // Le classement rentabilité dépend du coût réel, donné uniquement à la
    // Direction — pour un compte équipe allCoutsMap est vide, donc on ne
    // calcule/n'affiche pas ce classement (voir canSeeMargins côté Catalogue).
    const rentabilite = isDirection
      ? new Set(
          entries
            .sort((a, b) => b[1].marge - a[1].marge)
            .slice(0, 3)
            .map(([id]) => id)
        )
      : new Set<string>();
    return { topVenteIds: ventes, topRentabiliteIds: rentabilite };
  }, [allReservations, clients, allResaOptions, allResaTarifs, allCoutsMap, allRemboursements, isDirection]);

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    router.replace("/login");
    router.refresh();
  };

  if (!loaded) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#fafafa]">
        <Spinner />
      </div>
    );
  }

  const paypalPaiementsNonRattaches = paypalPaiements.filter(
    (p) => !p.rattache_client_id && !p.masque
  ).length;

  const demandesSiteNouvelles = allDemandesSite.filter((d) => d.statut === "nouvelle").length;

  const currentTab = TABS.find((t) => t.key === mode);
  const visibleSuivisSubs = effectiveSuivisVisibles
    ? SUIVIS_SUBS.filter((s) => effectiveSuivisVisibles.includes(s.key))
    : SUIVIS_SUBS;
  const visibleSuivisDuSuivi = visibleSuivisSubs.filter((s) => s.groupe === "suivi_du_suivi");

  // Contenu de la navigation (logo, onglets + sous-onglets, "Aperçu vu par",
  // statut de synchro) — partagé entre la sidebar fixe (desktop, ≥md) et le
  // menu plein écran mobile (<md, ouvert via la barre du bas). Un seul
  // endroit à maintenir pour ne pas laisser les deux versions diverger.
  const renderNavPanel = () => (
    <>
      <div className="flex items-center gap-2.5 px-4 py-5">
        <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-[#C9973E] text-sm font-semibold text-white">
          AD
        </div>
        <div className="min-w-0">
          <div className="font-heading truncate text-sm font-semibold text-[#171717]">Autour des Dunes</div>
          <div className="truncate text-[11px] text-[#666666]">Espace interne</div>
        </div>
      </div>

      <nav className="flex-1 space-y-0.5 px-2.5">
        {TABS.filter(
          (t) =>
            (t.key !== "direction" || effectiveIsDirection) &&
            (t.key !== "manager" || effectiveIsManager) &&
            (t.key !== "recap" || !hideRecapTopLevel) &&
            !effectiveNavMasque.includes(t.key)
        ).map((t) => {
          const Icon = t.icon;
          const active = mode === t.key;
          return (
            <div key={t.key}>
              <button
                onClick={() => {
                  if (luisGardeType === "verif" && t.key !== "suivis") {
                    toast("Encore un peu ! Termine tes 3 vérifications de dossier avant de repartir.");
                    return;
                  }
                  if (luisGardeType === "relance" && t.key !== "prospects") {
                    toast("Encore un peu ! Termine tes 3 relances avant de repartir.");
                    return;
                  }
                  setMode(t.key);
                  if (t.key === "planning") setPlanningSub("calendrier");
                  if (t.key === "preview" && !previewId && clients[0]) setPreviewId(clients[0].id);
                  setMobileMenuOpen(false);
                }}
                className={`flex w-full items-center gap-2.5 rounded-[6px] px-2.5 py-2 text-sm font-medium transition ${
                  active
                    ? "bg-[#fafafa] text-[#171717]"
                    : "text-[#666666] hover:bg-[#fafafa] hover:text-[#171717]"
                }`}
              >
                <Icon />
                <span className="flex min-w-0 flex-col items-start leading-tight">
                  <span className="truncate">{t.label}</span>
                  {arabicMode && (
                    <span dir="rtl" className="truncate text-[10px] font-normal text-[#999999]">
                      {t.labelAr}
                    </span>
                  )}
                </span>
              </button>
              {t.key === "suivis" && active && (
                <div className="ml-6 mt-0.5 space-y-0.5 border-l border-[#eaeaea] pl-2.5">
                  {visibleSuivisSubs
                    .filter((s) => s.groupe === "important")
                    .map((s) => (
                      <button
                        key={s.key}
                        onClick={() => {
                          if (luisGardeType === "verif" && s.key !== "verifs") {
                            toast("Encore un peu ! Termine tes 3 vérifications de dossier avant de repartir.");
                            return;
                          }
                          setSuivisSub(s.key);
                          setMobileMenuOpen(false);
                        }}
                        className={`flex w-full items-center justify-between rounded-[6px] px-2 py-1.5 text-left text-xs font-medium transition ${
                          suivisSub === s.key
                            ? "bg-[#fafafa] text-[#171717]"
                            : "text-[#666666] hover:bg-[#fafafa] hover:text-[#171717]"
                        }`}
                      >
                        <span className="flex min-w-0 flex-col items-start leading-tight">
                          <span className="truncate">{s.label}</span>
                          {arabicMode && (
                            <span dir="rtl" className="truncate text-[10px] font-normal text-[#999999]">
                              {s.labelAr}
                            </span>
                          )}
                        </span>
                        {s.key === "paypal" && paypalPaiementsNonRattaches > 0 && (
                          <span className="rounded-full bg-[#EE0000] px-1.5 py-0.5 text-[10px] font-semibold text-white">
                            +{paypalPaiementsNonRattaches}
                          </span>
                        )}
                        {s.key === "demandes_site" && demandesSiteNouvelles > 0 && (
                          <span className="rounded-full bg-[#EE0000] px-1.5 py-0.5 text-[10px] font-semibold text-white">
                            +{demandesSiteNouvelles}
                          </span>
                        )}
                      </button>
                    ))}
                  {visibleSuivisDuSuivi.length > 0 && (
                    <>
                      <div className="mb-0.5 mt-2 px-2 text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
                        Suivi du suivi
                      </div>
                      {visibleSuivisDuSuivi.map((s) => (
                        <button
                          key={s.key}
                          onClick={() => {
                            if (luisGardeType === "verif" && s.key !== "verifs") {
                              toast("Encore un peu ! Termine tes 3 vérifications de dossier avant de repartir.");
                              return;
                            }
                            setSuivisSub(s.key);
                            setMobileMenuOpen(false);
                          }}
                          className={`flex w-full items-center justify-between rounded-[6px] px-2 py-1.5 text-left text-xs font-medium transition ${
                            suivisSub === s.key
                              ? "bg-[#fafafa] text-[#171717]"
                              : "text-[#666666] hover:bg-[#fafafa] hover:text-[#171717]"
                          }`}
                        >
                          <span className="flex min-w-0 flex-col items-start leading-tight">
                            <span className="truncate">{s.label}</span>
                            {arabicMode && (
                              <span dir="rtl" className="truncate text-[10px] font-normal text-[#999999]">
                                {s.labelAr}
                              </span>
                            )}
                          </span>
                        </button>
                      ))}
                    </>
                  )}
                </div>
              )}
              {t.key === "planning" && active && (
                <div className="ml-6 mt-0.5 space-y-0.5 border-l border-[#eaeaea] pl-2.5">
                  {PLANNING_SUBS.map((s) => (
                    <button
                      key={s.key}
                      onClick={() => {
                        setPlanningSub(s.key);
                        setMobileMenuOpen(false);
                      }}
                      className={`flex w-full flex-col items-start rounded-[6px] px-2 py-1.5 text-left text-xs font-medium leading-tight transition ${
                        planningSub === s.key
                          ? "bg-[#fafafa] text-[#171717]"
                          : "text-[#666666] hover:bg-[#fafafa] hover:text-[#171717]"
                      }`}
                    >
                      <span className="truncate">{s.label}</span>
                      {arabicMode && (
                        <span dir="rtl" className="truncate text-[10px] font-normal text-[#999999]">
                          {s.labelAr}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}
              {t.key === "direction" && active && effectiveIsDirection && (
                <div className="ml-6 mt-0.5 space-y-0.5 border-l border-[#eaeaea] pl-2.5">
                  {DIRECTION_SUBS.map((s) => {
                    const hasChildren = !!s.children?.length;
                    // Une page avec des sous-pages s'ouvre dépliée dès qu'on
                    // est sur elle ou une de ses sous-pages — comme Notion,
                    // qui garde le fil des pages ouvert dans la sidebar
                    // tant qu'on navigue dedans.
                    const isExpanded =
                      expandedDirectionKeys.has(s.key) ||
                      directionSub === s.key ||
                      !!s.children?.some((c) => c.key === directionSub);
                    return (
                      <div key={s.key}>
                        <div className="flex items-center">
                          {hasChildren && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedDirectionKeys((prev) => {
                                  const next = new Set(prev);
                                  if (isExpanded) next.delete(s.key);
                                  else next.add(s.key);
                                  return next;
                                })
                              }
                              className="flex h-5 w-5 flex-shrink-0 items-center justify-center text-[#999999] hover:text-[#171717]"
                            >
                              <svg
                                viewBox="0 0 20 20"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.6"
                                className={`h-3 w-3 transition-transform ${isExpanded ? "rotate-90" : ""}`}
                              >
                                <path d="M7.5 5.5 12.5 10 7.5 14.5" strokeLinecap="round" strokeLinejoin="round" />
                              </svg>
                            </button>
                          )}
                          <button
                            onClick={() => {
                              setDirectionSub(s.key);
                              setMobileMenuOpen(false);
                            }}
                            className={`block w-full rounded-[6px] px-2 py-1.5 text-left text-xs font-medium transition ${
                              !hasChildren ? "ml-5" : ""
                            } ${
                              directionSub === s.key
                                ? "bg-[#fafafa] text-[#171717]"
                                : "text-[#666666] hover:bg-[#fafafa] hover:text-[#171717]"
                            }`}
                          >
                            {s.label}
                          </button>
                        </div>
                        {hasChildren && isExpanded && (
                          <div className="ml-5 space-y-0.5 border-l border-[#eaeaea] pl-2.5">
                            {s.children!.map((c) => (
                              <button
                                key={c.key}
                                onClick={() => {
                                  setDirectionSub(c.key);
                                  setMobileMenuOpen(false);
                                }}
                                className={`block w-full rounded-[6px] px-2 py-1.5 text-left text-xs font-medium transition ${
                                  directionSub === c.key
                                    ? "bg-[#fafafa] text-[#171717]"
                                    : "text-[#666666] hover:bg-[#fafafa] hover:text-[#171717]"
                                }`}
                              >
                                {c.label}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              {t.key === "help" && active && (
                <div className="ml-6 mt-0.5 space-y-0.5 border-l border-[#eaeaea] pl-2.5">
                  {HELP_SUBS.map((s) => (
                    <button
                      key={s.key}
                      onClick={() => {
                        setHelpSub(s.key);
                        setMobileMenuOpen(false);
                      }}
                      className={`block w-full rounded-[6px] px-2 py-1.5 text-left text-xs font-medium transition ${
                        helpSub === s.key
                          ? "bg-[#fafafa] text-[#171717]"
                          : "text-[#666666] hover:bg-[#fafafa] hover:text-[#171717]"
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              )}
              {t.key === "prospects" && active && (
                <div className="ml-6 mt-0.5 space-y-0.5 border-l border-[#eaeaea] pl-2.5">
                  {PROSPECTS_SUBS.map((s) => (
                    <button
                      key={s.key}
                      onClick={() => {
                        if (luisGardeType === "relance" && s.key !== "toutes") {
                          toast("Encore un peu ! Termine tes 3 relances avant de repartir.");
                          return;
                        }
                        setProspectsSub(s.key);
                        setMobileMenuOpen(false);
                      }}
                      className={`flex w-full flex-col items-start rounded-[6px] px-2 py-1.5 text-left text-xs font-medium leading-tight transition ${
                        prospectsSub === s.key
                          ? "bg-[#fafafa] text-[#171717]"
                          : "text-[#666666] hover:bg-[#fafafa] hover:text-[#171717]"
                      }`}
                    >
                      <span className="truncate">{s.label}</span>
                      {arabicMode && PROSPECTS_SUBS_AR[s.key] && (
                        <span dir="rtl" className="truncate text-[10px] font-normal text-[#999999]">
                          {PROSPECTS_SUBS_AR[s.key]}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}
              {t.key === "manager" && active && (
                <div className="ml-6 mt-0.5 space-y-0.5 border-l border-[#eaeaea] pl-2.5">
                  {MANAGER_SUBS.map((s) => (
                    <button
                      key={s.key}
                      onClick={() => {
                        setManagerSub(s.key);
                        setMobileMenuOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-[6px] px-2 py-1.5 text-left text-xs font-medium transition ${
                        managerSub === s.key
                          ? "bg-[#fafafa] text-[#171717]"
                          : "text-[#666666] hover:bg-[#fafafa] hover:text-[#171717]"
                      }`}
                    >
                      <span>{s.label}</span>
                      {managerSubCounts[s.key] > 0 && (
                        <span className="flex items-center gap-1 rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                          +{managerSubCounts[s.key]}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      {isDirection && (
        <div className="border-t border-[#eaeaea] px-2.5 py-3">
          <label className="mb-1 block px-0.5 text-[10px] font-medium uppercase tracking-wide text-neutral-400">
            Aperçu vu par
          </label>
          <select
            value={viewAs}
            onChange={(e) => setViewAs(e.target.value as typeof viewAs)}
            className={`w-full rounded-[6px] border-0 px-2.5 py-2 text-xs font-medium transition ${
              viewAs === "moi" ? "bg-[#fafafa] text-[#666666] hover:bg-[#eaeaea]" : "bg-[#C9973E] text-white"
            }`}
          >
            {viewAsOptions.map((o) => (
              <option key={o.key} value={o.key}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="border-t border-[#eaeaea] px-2.5 py-3">
        <div
          className={`px-2.5 pb-2 text-[11px] transition-opacity ${
            saveState === "error"
              ? "text-[#EE0000] opacity-100"
              : saveState === "saving"
                ? "text-[#C9973E] opacity-100"
                : "text-[#666666] opacity-100"
          }`}
        >
          {saveState === "error"
            ? "⚠ Non enregistré — nouvelle tentative…"
            : saveState === "saving"
              ? "Enregistrement…"
              : "Données synchronisées"}
        </div>
      </div>
    </>
  );

  return (
    <div className="flex min-h-screen bg-[#fafafa]">
      {/* Surveille la session : reprise silencieuse plutôt que
          redirection brutale vers /login, et journalisation de chaque
          événement d'authentification (migration 0241). */}
      <SessionSentinelle />
      {/* Un chargement en échec doit se voir, quel que soit l'onglet
          ouvert : sinon l'écran reste vide ou figé sans rien dire, et
          personne ne sait qu'il faut réessayer (vécu le 2026-12-27). */}
      {erreurChargement && (
        <div className="fixed inset-x-0 top-0 z-[90] flex flex-wrap items-center justify-center gap-3 bg-red-600 px-4 py-2 text-xs text-white shadow">
          <span>
            <strong>Des données n&apos;ont pas pu être chargées.</strong> L&apos;écran peut être
            incomplet. ({erreurChargement})
          </span>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-md bg-white px-2.5 py-1 font-medium text-red-700 hover:opacity-90"
          >
            Recharger la page
          </button>
        </div>
      )}
      <AppelReminders
        clients={clients}
        profiles={teamProfiles}
        planningShifts={teamPlanningShifts}
        currentUserId={userId}
      />
      <BusEscalationCenter
        profiles={teamProfiles}
        currentUserId={userId}
        onPendingChange={setBusEscalationsPending}
      />
      <JourEscalationCenter
        profiles={teamProfiles}
        currentUserId={userId}
        onPendingChange={setJourEscalationsPending}
      />
      <AssouanVerificationCenter
        profiles={teamProfiles}
        currentUserId={userId}
        onPendingChange={setAssouanVerificationsPending}
      />
      <AcompteAlerteCenter
        profiles={teamProfiles}
        currentUserId={userId}
        onPendingChange={setAcompteAlertesPending}
      />
      <RemarqueEmployeeCenter currentUserId={userId} />
      {!isDirection && (
        <PersonalNudgeAlert
          currentUserId={userId}
          clients={clients}
          verifications={allVerifications}
          reservations={allReservations}
          dernierePersonalReponseKommo={dernierePersonalReponseKommo}
          onOpenProspectsARelancer={openProspectsARelancer}
          onOpenAuRevoir={openAuRevoir}
          onOpenAvisClients={openAvisClients}
          onOpenClients={() => setMode("team")}
        />
      )}
      {effectiveLuisActif && (
        <LuisAssistant
          userId={userId}
          monPrenom={prenom}
          clients={clients}
          reservations={allReservations}
          verifications={allVerifications}
          planningShifts={teamPlanningShifts}
          clientHotels={allClientHotels}
          onForcerVerifDossier={() => {
            setMode("suivis");
            setSuivisSub("verifs");
          }}
          onForcerRelance={openProspectsARelancer}
          onGardeChange={setLuisGardeType}
        />
      )}
      {(prenom === "Sylvie" || prenom === "Justine") && (
        <RecapHebdoAssistant userId={userId} monPrenom={prenom} />
      )}
      <BilletRappels reservations={allReservations} clients={clients} userEmail={userEmail} />
      <BilletEnvoiRappels
        reservations={allReservations}
        clients={clients}
        onUpdateReservation={updateReservationById}
      />
      {/* Popup désactivée à la demande de Mélanie le 03/09/2026 — trop
          fréquente/gênante même après le filtre du 1er septembre. Le
          rattachement des paiements PayPal reste possible manuellement via
          Suivis > Paiements PayPal. Réactiver en remettant ce composant. */}
      {false && (
        <PaypalPaiementRappel
          paypalPaiements={paypalPaiements.filter((p) => p.paypal_recu_le >= "2026-09-01")}
          clients={clients}
          onRattacher={rattacherPaypalPaiement}
        />
      )}
      <AnnulationHossamAlert reservations={allReservations} clients={clients} userEmail={userEmail} />
      <CongeDemandeAlert isDirection={isDirection} conges={teamConges} profiles={teamProfiles} />
      {/* La pop-up DoublonPossibleAlert a été retirée le 2026-12-26 :
          elle s'ouvrait à chaque chargement sur le premier doublon venu et
          bloquait l'écran. Après l'acceptation en bloc des 224 anciens
          leads "Incoming leads", elle revenait en boucle sur de simples
          homonymes. Les mêmes cas vivent maintenant dans Suivis >
          "Doublons à trancher" (DoublonsAView) et dans le bandeau de la
          fiche (DoublonProspectBadge), sans rien bloquer. */}
      {NOUVEAU_CLIENT_CONFIRME_ALERT_ACTIVE && (
        <NouveauClientConfirmeAlert
          clients={clients}
          profiles={teamProfiles}
          onOpenClient={openClient}
          onAssigner={(id, assignee) =>
            updateClientById(id, {
              confirmation_assignee_a: assignee,
              confirmation_assignee_a_le: new Date().toISOString(),
            })
          }
          onRevert={(id) =>
            updateClientById(id, { confirmation_assignee_a: null, confirmation_assignee_a_le: null })
          }
        />
      )}
      {prospectSummaryId &&
        (() => {
          const c = clients.find((cl) => cl.id === prospectSummaryId);
          if (!c) return null;
          return (
            <ProspectSummaryModal
              client={c}
              reservations={allReservations.filter((r) => r.client_id === c.id)}
              onClose={() => setProspectSummaryId(null)}
              onUpdateClient={(patch) => updateClientById(c.id, patch)}
              onConfirmClient={async () => {
                await updateClientById(c.id, { statut: "Client confirmé" });
                setProspectSummaryId(null);
              }}
              onUpdateReservation={updateReservationById}
              onDeleteReservation={deleteReservationSimple}
            />
          );
        })()}
      {soldePaypalConfirm &&
        (() => {
          const c = clients.find((cl) => cl.id === soldePaypalConfirm.clientId);
          if (!c) {
            setSoldePaypalConfirm(null);
            return null;
          }
          return (
            <SoldePayeConfirmModal
              client={c}
              reservations={allReservations.filter((r) => r.client_id === c.id)}
              resaOptions={allResaOptions}
              resaTarifs={allResaTarifs}
              paiementsEtapes={allPaiementsEtapes.filter((e) => e.client_id === c.id)}
              newLabel="Payé - PayPal ✅"
              onCancel={() => setSoldePaypalConfirm(null)}
              onConfirm={async (activiteIds) => {
                await updateClientById(soldePaypalConfirm.clientId, soldePaypalConfirm.patch);
                activiteIds.forEach((id) => updateReservationById(id, { paiement_statut: "paye_paypal" }));
                setSoldePaypalConfirm(null);
              }}
            />
          );
        })()}
      {showSharedAlertPopup && sharedAlerts.length > 0 && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="flex max-h-[85dvh] w-full max-w-md flex-col rounded-lg border border-[#eaeaea] bg-white shadow-xl">
            {/* Liste seule scrollable, bouton toujours visible en bas — sans
                ça, plus de 5-6 sorties partagées poussait "J'ai compris" hors
                de l'écran sur mobile, sans aucun moyen de scroller jusqu'à lui
                pour fermer le pop-up (vécu par l'équipe, 2026-09-25). */}
            <div className="min-h-0 overflow-y-auto p-5 pb-0">
              <div className="flex items-center gap-2">
                <span className="text-lg">📣</span>
                <p className="font-heading text-base font-semibold text-[#171717]">
                  À remplir en priorité cette semaine
                </p>
              </div>
              <p className="mt-1 text-xs text-neutral-500">
                {sharedAlerts.length} sortie{sharedAlerts.length > 1 ? "s" : ""} partagée
                {sharedAlerts.length > 1 ? "s" : ""} {sharedAlerts.length > 1 ? "ont" : "a"} encore des
                places libres. Poussez-les dans vos ventes.
              </p>
              <div className="mt-4 space-y-2 pb-5">
                {sharedAlerts.map((a) => {
                const d = new Date(a.date + "T00:00:00");
                const dateLabel = d.toLocaleDateString("fr-FR", {
                  weekday: "long",
                  day: "numeric",
                  month: "long",
                });
                const rempli = a.capacite - a.reste;
                return (
                  <div key={`${a.label}-${a.date}`} className="rounded-md border border-[#eaeaea] p-3">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="text-sm font-medium text-[#171717]">{a.label}</p>
                      <span className="whitespace-nowrap text-xs text-neutral-500">{dateLabel}</span>
                    </div>
                    <div className="mt-1.5 flex items-center gap-2">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#f5a623]/20">
                        <div
                          className="h-full rounded-full bg-[#C9973E]"
                          style={{ width: `${Math.round((rempli / a.capacite) * 100)}%` }}
                        />
                      </div>
                      <span className="whitespace-nowrap text-xs font-medium text-[#8B4531]">
                        {rempli}/{a.capacite} réservées — {a.reste} restante{a.reste > 1 ? "s" : ""}
                      </span>
                    </div>
                  </div>
                );
                })}
              </div>
            </div>
            <div className="flex-shrink-0 p-5 pt-4">
              <button
                onClick={dismissSharedAlertPopup}
                className="w-full rounded-md bg-[#171717] px-3 py-2 text-sm font-medium text-white hover:opacity-90"
              >
                J&apos;ai compris
              </button>
            </div>
          </div>
        </div>
      )}
      <aside className="hidden w-56 flex-shrink-0 flex-col border-r border-[#eaeaea] bg-white md:flex">
        {renderNavPanel()}
      </aside>

      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative flex h-full w-72 max-w-[85vw] flex-col overflow-y-auto bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-[#eaeaea] px-3 py-3">
              <span className="font-heading text-sm font-semibold text-[#171717]">Menu</span>
              <button
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Fermer le menu"
                className="rounded-md p-1.5 text-[#666666] hover:bg-[#fafafa]"
              >
                ✕
              </button>
            </div>
            {renderNavPanel()}
            <div className="border-t border-[#eaeaea] px-2.5 py-3">
              <div className="truncate px-2.5 pb-2 text-[11px] text-[#666666]">{userEmail}</div>
              <div className="flex flex-col gap-1">
                <ChangePasswordButton />
                <button
                  onClick={handleSignOut}
                  className="appearance-none rounded-md border border-[#eaeaea] px-3 py-2 text-left text-sm font-medium text-[#171717] hover:bg-[#fafafa]"
                >
                  Déconnexion
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-2 border-b border-[#666666]/15 bg-white px-3 py-3 md:gap-3 md:px-6">
          <h1 className="flex-shrink-0 truncate whitespace-nowrap font-heading text-base font-semibold text-[#171717]">
            {currentTab?.label}
          </h1>
          <div className="flex min-w-0 flex-1 justify-center">
            <GlobalSearch
              clients={clients}
              reservations={allReservations}
              onOpenClient={openClient}
            />
          </div>
          <div className="hidden flex-shrink-0 items-center gap-3 text-sm text-neutral-500 md:flex">
            <span className="hidden max-w-[180px] truncate sm:inline">{userEmail}</span>
            <ChangePasswordButton />
            <button
              onClick={handleSignOut}
              className="appearance-none whitespace-nowrap rounded-[6px] border border-[#eaeaea] px-3 py-1.5 text-[#171717] hover:bg-[#fafafa]"
            >
              Déconnexion
            </button>
          </div>
        </header>

        <div className="flex min-h-0 flex-1 flex-col pb-14 md:pb-0">
      {mode === "dashboard" && (
        <div className="flex-1 overflow-y-auto">
          {!planningLoaded ? (
            <Spinner />
          ) : (
            <DashboardView
              userEmail={effectiveUserEmail}
              viewAsUserId={simulatedProfile ? effectiveUserId : undefined}
              clients={clients}
              reservations={allReservations}
              resaOptions={allResaOptions}
              resaTarifs={allResaTarifs}
              isDirection={effectiveIsDirection}
              onOpenClient={openClient}
              onOpenClientForNewActivity={openClientForNewActivity}
              onOpenClientForCancelActivity={openClientForCancelActivity}
              onOpenClientForRemboursement={openClientForRemboursement}
              onOpenClientForPaiements={openClientForPaiements}
              onOpenRemboursements={openRemboursements}
              onOpenRdvPaiements={openRdvPaiements}
              onOpenPickupsChambres={openPickupsChambres}
              onOpenNumerosChambre={openNumerosChambre}
              onOpenAuRevoir={openAuRevoir}
              onOpenAvisClients={openAvisClients}
              onOpenBilletsAvion={openBilletsAvion}
              onOpenPaypalPaiements={openPaypalPaiements}
              paypalPaiementsNonRattaches={paypalPaiementsNonRattaches}
              onCreateClient={addClient}
              onUpdateClient={updateClientById}
              onUpdateReservation={updateReservationById}
              onMarquerRepriseReglee={marquerRepriseRegleeGlobal}
              onReporterReste={reporterResteAProchaineActiviteGlobal}
              paiementsPrevus={allPaiementsPrevus}
              onMarquerPaiementPrevuRegle={marquerPaiementPrevuRegleGlobal}
              onDeleteClient={deleteClient}
              catalogue={catalogue}
              showTeamShiftsToday={effectiveNavMasque.includes("rh")}
              teamPlanningShifts={teamPlanningShifts}
              teamProfiles={teamProfiles}
              displayFirstName={effectivePrenom}
              paiementsEtapes={allPaiementsEtapes}
              clientHotels={allClientHotels}
              sharedAlerts={sharedAlerts}
              onRevoirPlacesRestantes={() => setShowSharedAlertPopup(true)}
            />
          )}
        </div>
      )}

      {mode === "prospects" && (
        <div className="flex flex-1 flex-col">
          <div className="flex items-center gap-2 border-b border-[#666666]/10 bg-white px-3 py-1.5">
            <QuickAddClient
              onCreate={addClient}
              onUpdateClient={updateClientById}
              clients={clients}
              onDeleteClient={deleteClient}
              onFusionner={fusionnerClients}
              onOpenClient={openClient}
              defaultStatut="Prospect"
            />
          </div>
          <PipelineView
            clients={scoped}
            statuts={activeStatuts}
            groupBy="statut"
            onUpdateStatut={(id, statut) => updateClientById(id, { statut })}
            onOpenClient={(id) => setProspectSummaryId(id)}
            selectable
            onArchiverClient={(id) => archiverProspects([id])}
            onArchiverClients={archiverProspects}
          />
        </div>
      )}

      {mode === "team" && (
        <div className="flex flex-1 flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#666666]/10 bg-white px-3 py-1.5">
            <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto sm:flex-1">
              <button
                onClick={() => setClientListExpanded((v) => !v)}
                title={clientListExpanded ? "Masquer la liste des clients" : "Afficher la liste des clients"}
                className="hidden h-[30px] w-7 flex-shrink-0 items-center justify-center rounded-md text-neutral-500 hover:bg-[#fafafa] md:flex"
              >
                <span className={`inline-block transition-transform ${clientListExpanded ? "rotate-90" : ""}`}>
                  ›
                </span>
              </button>
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Rechercher un client…"
                className="min-w-0 flex-1 rounded-md border border-neutral-300 px-2 py-1.5 text-sm focus:border-[#171717] focus:outline-none sm:w-56 sm:flex-none"
              />
              <QuickAddClient
                onCreate={addClient}
                onUpdateClient={updateClientById}
                clients={clients}
                onDeleteClient={deleteClient}
                onFusionner={fusionnerClients}
                onOpenClient={openClient}
                defaultStatut="Client confirmé"
              />
            </div>
            <div className="flex gap-1">
            <button
              onClick={() => setTeamView("liste")}
              className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                teamView === "liste"
                  ? "bg-[#171717] text-white"
                  : "text-[#171717] hover:bg-[#fafafa]"
              }`}
            >
              Liste
            </button>
            <button
              onClick={() => setTeamView("pipeline")}
              className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                teamView === "pipeline"
                  ? "bg-[#171717] text-white"
                  : "text-[#171717] hover:bg-[#fafafa]"
              }`}
            >
              Pipeline
            </button>
            </div>
          </div>

          {teamView === "pipeline" ? (
            <PipelineView
              clients={scoped}
              statuts={activeStatuts}
              groupBy="timing"
              onUpdateStatut={(id, statut) => updateClientById(id, { statut })}
              // openClient, pas setSelectedId seul : il remet le mode et le
              // sous-onglet sur ceux du statut de la fiche. Sans ça,
              // ouvrir depuis le Kanban une carte dont le statut n'est pas
              // celui du sous-onglet courant sélectionnait bien la fiche
              // mais n'affichait rien — activeStatuts ne la contient pas
              // (le "la page ne m'affiche pas la fiche" de Mélanie).
              onOpenClient={(id) => {
                openClient(id);
                setTeamView("liste");
              }}
            />
          ) : (
        <div className="flex flex-1 overflow-hidden">
          {/* Sur mobile, aside et main occupent chacun tout l'écran (jamais
              côte à côte comme sur desktop) — sans client sélectionné,
              aucun des deux n'avait de raison de se monter (aside gaté par
              clientListExpanded/query, main caché par "hidden md:block"),
              laissant un écran entièrement blanc au premier chargement de
              l'onglet Clients ou après "‹ Retour à la liste". */}
          {(clientListExpanded ||
            query.trim() ||
            !selected ||
            !activeStatuts.includes(selected.statut)) && (
          <aside
            className={`${
              !selected || !activeStatuts.includes(selected.statut) ? "flex w-full" : "hidden"
            } flex-col border-r border-[#666666]/20 bg-white md:flex md:w-72`}
          >
              <>
                {allTags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 border-b border-[#666666]/10 p-2">
                    {allTags.map((tag) => (
                      <button
                        key={tag}
                        onClick={() => setTagFilter(tagFilter === tag ? null : tag)}
                        className={`rounded-full border px-2 py-0.5 text-xs ${
                          tagFilter === tag
                            ? "border-[#171717] bg-[#171717] text-white"
                            : "border-neutral-200 text-neutral-500"
                        }`}
                      >
                        {tag}
                      </button>
                    ))}
                  </div>
                )}
                <div className="flex-1 overflow-y-auto">
                  {/* « Aucun client » ne doit jamais s'afficher quand c'est
                      en réalité le chargement qui a échoué : la liste vide
                      ressemblait à une base vide (vécu le 2026-12-27). */}
                  {erreurChargement ? (
                    <div className="m-3 rounded-md border border-red-300 bg-red-50 p-3 text-xs text-red-900">
                      <p className="font-medium">Les clients n&apos;ont pas pu être chargés.</p>
                      <p className="mt-1 text-red-800">{erreurChargement}</p>
                      <button
                        type="button"
                        onClick={() => rechargerDonneesRef.current()}
                        className="mt-2 rounded-md bg-red-700 px-2.5 py-1 font-medium text-white hover:opacity-90"
                      >
                        Réessayer
                      </button>
                    </div>
                  ) : (
                    filtered.length === 0 && (
                      <div className="p-4 text-sm text-neutral-400">Aucun client.</div>
                    )
                  )}
                  {/* Sans recherche, cette liste peut afficher tous les clients
                      confirmés (400+) sans aucune virtualisation — chaque
                      bouton monté ralentit le rendu, surtout à l'ouverture
                      d'une fiche juste après (3 setState d'affilée). Plafonné
                      à 150 tant qu'aucune recherche n'affine — une recherche
                      retire toujours ce plafond, jamais de client caché à
                      qui cherche par son nom. */}
                  {(query.trim() ? filtered : filtered.slice(0, 150)).map((c) => (
                    <button
                      key={c.id}
                      onClick={() => {
                        setSelectedId(c.id);
                        setQuery("");
                        setClientListExpanded(false);
                      }}
                      className={`block w-full border-b border-[#666666]/10 px-4 py-3 text-left ${
                        c.id === selectedId ? "bg-[#fafafa]" : "hover:bg-[#fafafa]/50"
                      }`}
                    >
                      <div className="font-medium text-[#171717]">
                        {c.nom || "Sans nom"}
                      </div>
                      <div className="mt-1 flex items-center gap-2 text-xs">
                        <span
                          className="rounded-full px-2 py-0.5 text-white"
                          style={{ backgroundColor: STATUT_COLORS[c.statut] }}
                        >
                          {c.statut}
                        </span>
                        {c.date_debut && (
                          <span className="font-amounts text-neutral-500">
                            {fmtDate(c.date_debut)}
                          </span>
                        )}
                        {(c.tags || []).map((tag) => (
                          <span
                            key={tag}
                            className="rounded-full bg-[#fafafa] px-2 py-0.5 text-[#171717]"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    </button>
                  ))}
                  {!query.trim() && filtered.length > 150 && (
                    <div className="p-4 text-center text-xs text-neutral-400">
                      150 sur {filtered.length} affichés — tape un nom pour affiner.
                    </div>
                  )}
                </div>
              </>
          </aside>
          )}

          <main
            className={`${
              !selected || !activeStatuts.includes(selected.statut) ? "hidden md:block" : "block"
            } flex-1 overflow-y-auto p-3 md:p-6`}
          >
            {!selected || !activeStatuts.includes(selected.statut) ? (
              <div className="text-neutral-400">Sélectionne ou crée un client pour commencer.</div>
            ) : (
              <>
                <button
                  onClick={() => setSelectedId(null)}
                  className="mb-3 flex items-center gap-1 text-sm font-medium text-[#666666] hover:text-[#171717] md:hidden"
                >
                  ‹ Retour à la liste
                </button>
                <DoublonProspectBadge
                  client={selected}
                  clients={clients}
                  onOpenClient={openClient}
                  onFusionner={fusionnerClients}
                  onPasUnDoublon={(id) => updateClientById(id, { doublon_traite: true })}
                />
                <ClientDetail
                  key={selected.id}
                  client={selected}
                  allClients={clients}
                  onChange={updateSelected}
                  onDelete={() => deleteClient(selected.id)}
                  onJumpToClient={openClient}
                  onDuplicateAsNewStay={duplicateAsNewStay}
                  onDeleteClientById={deleteClient}
                  canSeeMargins={effectiveIsDirection}
                  catalogue={catalogue}
                  catalogueJours={catalogueJours}
                  catalogueTarifs={catalogueTarifs}
                  transfertTarifs={transfertTarifs}
                  catalogueOptions={catalogueOptions}
                  packs={packs}
                  onOpenHelp={() => setMode("help")}
                  autoOpenActivity={activityAutoOpenClientId === selected.id}
                  onAutoOpenActivityHandled={() => setActivityAutoOpenClientId(null)}
                  autoOpenSection={sectionAutoOpen?.clientId === selected.id ? sectionAutoOpen.section : undefined}
                  onAutoOpenSectionHandled={() => setSectionAutoOpen(null)}
                  onActiviteDataChanged={() =>
                    refreshAll({ planningLoaded, suivisLoaded, modifsLoaded, remarquesLoaded, isDirection })
                  }
                />
              </>
            )}
          </main>
        </div>
          )}
        </div>
      )}

      {mode === "catalogue" && (
        <div className="flex-1 overflow-y-auto">
          <div className="flex gap-2 border-b border-[#eaeaea] px-4 pt-3">
            <button
              onClick={() => setCatalogueSubView("activites")}
              className={`rounded-t-md px-3 py-1.5 text-sm font-medium ${
                catalogueSubView === "activites"
                  ? "border border-b-0 border-[#eaeaea] bg-white text-[#171717]"
                  : "text-[#666666] hover:text-[#171717]"
              }`}
            >
              Activités
            </button>
            <button
              onClick={() => setCatalogueSubView("packs")}
              className={`rounded-t-md px-3 py-1.5 text-sm font-medium ${
                catalogueSubView === "packs"
                  ? "border border-b-0 border-[#eaeaea] bg-white text-[#171717]"
                  : "text-[#666666] hover:text-[#171717]"
              }`}
            >
              Packs
            </button>
          </div>
          {catalogueSubView === "packs" ? (
            <PacksAdminView packs={packs} catalogue={catalogue} onAdd={addPack} onUpdate={updatePack} onDelete={deletePack} />
          ) : (
          <CatalogueView
            items={catalogueWithMarges}
            onAdd={addCatalogueItem}
            onUpdate={updateCatalogueItem}
            onReorder={reorderCatalogueItem}
            onDelete={deleteCatalogueItem}
            onDuplicate={duplicateCatalogueItem}
            tarifs={catalogueTarifs}
            onAddTarif={addCatalogueTarif}
            onUpdateTarif={updateCatalogueTarif}
            onDeleteTarif={deleteCatalogueTarif}
            transfertTarifs={transfertTarifs}
            onAddTransfertTarif={addTransfertTarif}
            onUpdateTransfertTarif={updateTransfertTarif}
            onDeleteTransfertTarif={deleteTransfertTarif}
            options={catalogueOptions}
            onAddOption={addCatalogueOption}
            onUpdateOption={updateCatalogueOption}
            onDeleteOption={deleteCatalogueOption}
            faq={catalogueFaq}
            onAddFaq={addCatalogueFaq}
            onUpdateFaq={updateCatalogueFaq}
            onDeleteFaq={deleteCatalogueFaq}
            jours={catalogueJours}
            onAddJour={addCatalogueJour}
            onUpdateJour={updateCatalogueJour}
            onDeleteJour={deleteCatalogueJour}
            onMoveJour={moveCatalogueJour}
            topVenteIds={topVenteIds}
            topRentabiliteIds={topRentabiliteIds}
            canSeeMargins={effectiveIsDirection}
          />
          )}
        </div>
      )}

      {mode === "planning" && (
        <div className="flex-1 overflow-y-auto">
          {!planningLoaded ? (
            <Spinner />
          ) : (
            <PlanningView
              sub={planningSub}
              clients={clients}
              reservations={allReservations}
              resaOptions={allResaOptions}
              resaTarifs={allResaTarifs}
              paiementsEtapes={allPaiementsEtapes}
              paiementsPrevus={allPaiementsPrevus}
              catalogue={catalogue}
              onOpenClient={openClient}
              onOpenRdvPaiement={openRdvPaiements}
              onUpdateReservation={updateReservationById}
              onUpdateClient={updateClientById}
              focusReservationId={focusReservationId}
              onBackToBillet={focusReservationId ? backFromReservationFocus : undefined}
              canDownloadPasseport={effectiveCanDownloadPasseport}
            />
          )}
        </div>
      )}

      {mode === "recap" && (
        <div className="flex-1 overflow-y-auto">
          {!planningLoaded ? (
            <Spinner />
          ) : (
            <RecapMoisView
              reservations={allReservations}
              clients={clients}
              resaOptions={allResaOptions}
              resaTarifs={allResaTarifs}
              paiementsEtapes={allPaiementsEtapes}
              paiementsPrevus={allPaiementsPrevus}
              onOpenClient={openClient}
              onOpenRdvPaiement={openRdvPaiements}
              onUpdateReservation={updateReservationById}
              onUpdateClient={updateClientById}
            />
          )}
        </div>
      )}

      {mode === "suivis" && (
        <div className="flex-1 overflow-y-auto">
          {!suivisLoaded ? (
            <Spinner />
          ) : (
            <SuivisView
              sub={suivisSub}
              clientHotels={allClientHotels}
              clients={clients}
              reservations={allReservations}
              resaOptions={allResaOptions}
              resaTarifs={allResaTarifs}
              paiementsEtapes={allPaiementsEtapes}
              paiementsPrevus={allPaiementsPrevus}
              remboursements={allRemboursements}
              onUpdateRemboursement={updateRemboursement}
              onDeleteRemboursement={deleteRemboursement}
              isDirection={effectiveIsDirection}
              verifications={allVerifications}
              paypalPaiements={paypalPaiements}
              onRattacherPaiement={rattacherPaypalPaiement}
              onMasquerPaiement={masquerPaypalPaiement}
              profiles={teamProfiles}
              currentUserId={userId}
              planningShifts={teamPlanningShifts}
              catalogue={catalogue}
              onUpdateClient={updateClientById}
              onFusionnerDoublon={fusionnerClients}
              onUpdateReservation={updateReservationById}
              onOpenClient={openClient}
              initialRdvModalClientId={rdvAutoOpenClientId}
              initialBilletId={billetAutoOpenId}
              onOpenReservationActivity={openReservationFromBillet}
              onAddClient={addClient}
              catalogueTarifs={catalogueTarifs}
              transfertTarifs={transfertTarifs}
              catalogueOptions={catalogueOptions}
              packs={packs}
              onDeleteClientById={deleteClient}
              onDuplicateAsNewStay={duplicateAsNewStay}
              onOpenHelp={() => setMode("help")}
              demandes={allDemandesSite}
              onCreerDossierDepuisDemande={creerDossierDepuisDemande}
              onMarquerDemandeStatut={marquerDemandeStatut}
            />
          )}
        </div>
      )}

      {mode === "rh" && (
        <div className="flex-1 overflow-y-auto">
          <PlanningRHView isDirection={effectiveIsDirection} viewAsUserId={simulatedProfile ? effectiveUserId : undefined} />
        </div>
      )}

      {mode === "generateur" && (
        <div className="flex flex-1 flex-col overflow-y-auto">
          {effectiveIsDirection ? (
            <>
              <div className="mx-auto mt-4 flex w-full max-w-3xl gap-2 px-6">
                <button
                  type="button"
                  onClick={() => setGenerateurSub("redaction")}
                  className={`rounded-md px-3 py-1.5 text-sm font-medium ${
                    generateurSub === "redaction"
                      ? "bg-[#171717] text-white"
                      : "border border-neutral-300 text-neutral-600 hover:bg-[#fafafa]"
                  }`}
                >
                  1. Rédaction d&apos;un programme
                </button>
                <button
                  type="button"
                  onClick={() => setGenerateurSub("generation")}
                  className={`rounded-md px-3 py-1.5 text-sm font-medium ${
                    generateurSub === "generation"
                      ? "bg-[#171717] text-white"
                      : "border border-neutral-300 text-neutral-600 hover:bg-[#fafafa]"
                  }`}
                >
                  2. Génération d&apos;un programme
                </button>
              </div>
              {generateurSub === "redaction" ? (
                <RedactionProgramView catalogue={catalogue} clients={clients} catalogueOptions={catalogueOptions} catalogueJours={catalogueJours} transfertTarifs={transfertTarifs} onCreateClient={addClient} onDeleteClient={deleteClient} onOpenClient={openClient} />
              ) : (
                <GeneratorView catalogue={catalogue} clients={clients} />
              )}
            </>
          ) : effectiveCanRedactionSeule ? (
            // Sylvie/Justine/Laura rédigent les programmes elles-mêmes :
            // accès à la Rédaction, mais pas à la Génération auto, qui
            // propose des activités que personne n'a choisies — un
            // programme envoyé au client ne doit contenir que ce qui a été
            // décidé. Pas de barre de sous-onglets ici : il n'y a qu'un
            // outil à leur montrer.
            <RedactionProgramView catalogue={catalogue} clients={clients} catalogueOptions={catalogueOptions} catalogueJours={catalogueJours} transfertTarifs={transfertTarifs} onCreateClient={addClient} onDeleteClient={deleteClient} onOpenClient={openClient} />
          ) : (
            <OutilEnConstruction />
          )}
        </div>
      )}

      {mode === "preview" && (
        <div className={`flex-1 overflow-y-auto ${effectiveIsDirection ? "" : "flex"}`}>
          {!effectiveIsDirection ? (
            <OutilEnConstruction />
          ) : (
            (() => {
            // L'aperçu simule ce qu'un client confirmé voit de son propre
            // dossier — un prospect n'a pas encore de dossier à prévisualiser.
            const previewableClients = clients.filter((c) => CLIENT_STATUTS.includes(c.statut));
            if (previewableClients.length === 0) {
              return <div className="p-6 text-neutral-400">Créez un client pour voir son aperçu.</div>;
            }
            const previewClient =
              previewableClients.find((c) => c.id === previewId) || previewableClients[0];
            return (
              <>
                <div className="mx-auto max-w-xl px-6 pt-6">
                  <select
                    value={previewClient.id}
                    onChange={(e) => setPreviewId(e.target.value)}
                    className="input w-full"
                  >
                    {previewableClients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nom || "Sans nom"}
                      </option>
                    ))}
                  </select>
                </div>
                <ClientPreviewView client={previewClient} catalogue={catalogue} />
              </>
            );
            })()
          )}
        </div>
      )}

      {mode === "help" && (
        <div className="flex-1 overflow-y-auto">
          <HelpView tab={helpSub} />
        </div>
      )}

      {mode === "direction" && (
        <div className="flex-1 overflow-y-auto">
          {!effectiveIsDirection ? (
            <div className="flex flex-1 items-center justify-center p-10">
              <div className="w-full max-w-sm rounded-md bg-white p-6 text-center">
                <p className="text-sm text-neutral-500">
                  Cette section est réservée à la Direction.
                </p>
              </div>
            </div>
          ) : !planningLoaded ||
            ((directionSub === "remboursements" || directionSub === "dashboard") && !suivisLoaded) ? (
            <Spinner />
          ) : directionSub === "remboursements" ? (
            // Même contenu que Suivis > Remboursements — dupliqué ici
            // temporairement (à retirer de Suivi une fois migré vers le
            // dashboard, voir demande de Mélanie).
            <SuivisView
              sub="remb"
              clients={clients}
              reservations={allReservations}
              resaOptions={allResaOptions}
              resaTarifs={allResaTarifs}
              paiementsEtapes={allPaiementsEtapes}
              remboursements={allRemboursements}
              onUpdateRemboursement={updateRemboursement}
              onDeleteRemboursement={deleteRemboursement}
              isDirection={effectiveIsDirection}
              verifications={allVerifications}
              paypalPaiements={paypalPaiements}
              onRattacherPaiement={rattacherPaypalPaiement}
              onMasquerPaiement={masquerPaypalPaiement}
              profiles={teamProfiles}
              currentUserId={userId}
              planningShifts={teamPlanningShifts}
              catalogue={catalogue}
              onUpdateClient={updateClientById}
              onUpdateReservation={updateReservationById}
              onOpenClient={openClient}
              initialRdvModalClientId={null}
              initialBilletId={null}
              onOpenReservationActivity={openReservationFromBillet}
            />
          ) : (
            <DirectionView
              sub={directionSub}
              clients={clients}
              reservations={allReservations}
              resaOptions={allResaOptions}
              resaTarifs={allResaTarifs}
              catalogue={catalogueWithMarges}
              onUpdateCatalogueItem={updateCatalogueItem}
              coutsMap={allCoutsMap}
              onUpdateCoutReel={updateCoutReelDepuisDirection}
              coutsVerifieMap={allCoutsVerifieMap}
              onUpdateCoutVerifie={updateCoutVerifieDepuisDirection}
              catalogueModificationRequests={catalogueModificationRequests}
              onResolveCatalogueModificationRequest={resolveCatalogueModificationRequest}
              transfertTaxeModificationRequests={transfertTaxeModificationRequests}
              onResolveTransfertTaxeModificationRequest={resolveTransfertTaxeModificationRequest}
              remboursements={allRemboursements}
              taches={directionTaches}
              onAddTache={addDirectionTache}
              onUpdateTache={updateDirectionTache}
              onDeleteTache={deleteDirectionTache}
              teamProfiles={teamProfiles}
              onOpenClient={openClient}
              onNavigateSub={setDirectionSub}
              paiementsEtapes={allPaiementsEtapes}
              paiementsPrevus={allPaiementsPrevus}
              onOpenRdvPaiement={openRdvPaiements}
              onUpdateReservation={updateReservationById}
              onUpdateClient={updateClientById}
            />
          )}
        </div>
      )}

      {mode === "manager" && (
        <div className="flex-1 overflow-y-auto">
          {!effectiveIsManager ? (
            <div className="flex flex-1 items-center justify-center p-10">
              <div className="w-full max-w-sm rounded-md bg-white p-6 text-center">
                <p className="text-sm text-neutral-500">Cette section est réservée aux managers.</p>
              </div>
            </div>
          ) : !effectiveIsDirection ? (
            // Manager en pause pour Sylvie (compte réel, ou aperçu "Vue
            // manager" de la Direction) — même traitement que Générateur/
            // Aperçu client tant que ce n'est pas prêt à être utilisé.
            // "Vue Hossam" reste en Direction complète, donc voit le vrai
            // Manager.
            <OutilEnConstruction />
          ) : !planningLoaded ? (
            <Spinner />
          ) : (
            <ManagerView
              sub={managerSub}
              clients={clients}
              reservations={allReservations}
              resaOptions={allResaOptions}
              resaTarifs={allResaTarifs}
              catalogue={catalogue}
              onOpenClient={openClient}
              onOpenCatalogue={() => setMode("catalogue")}
              busEscalations={busEscalationsPending}
              jourEscalations={jourEscalationsPending}
              assouanVerifications={assouanVerificationsPending}
              acompteAlertes={acompteAlertesPending}
              profiles={teamProfiles}
              currentUserId={userId}
              remarquesEmploye={remarquesEmploye}
              onRemarqueSent={(r) => setRemarquesEmploye((prev) => [r, ...prev])}
              kommoReponsesEmploye={kommoReponsesEmploye}
            />
          )}
        </div>
      )}

      {mode !== "dashboard" &&
        mode !== "team" &&
        mode !== "prospects" &&
        mode !== "catalogue" &&
        mode !== "planning" &&
        mode !== "suivis" &&
        mode !== "rh" &&
        mode !== "generateur" &&
        mode !== "preview" &&
        mode !== "help" &&
        mode !== "direction" &&
        mode !== "manager" &&
        mode !== "recap" && (
          <div className="flex flex-1 items-center justify-center text-neutral-400">
            Bientôt disponible.
          </div>
        )}
        </div>
      </div>

      <nav
        className="fixed inset-x-0 bottom-0 z-40 flex items-stretch border-t border-[#eaeaea] bg-white md:hidden"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        {(
          [
            {
              key: "menu",
              label: "Menu",
              icon: IconMenu,
              active: mobileMenuOpen,
              onClick: () => setMobileMenuOpen(true),
            },
            {
              key: "dashboard",
              label: "Accueil",
              icon: IconHome,
              active: mode === "dashboard",
              onClick: () => setMode("dashboard"),
            },
            {
              key: "team",
              label: "Clients",
              icon: IconUsers,
              active: mode === "team",
              onClick: () => setMode("team"),
            },
            {
              key: "planning",
              label: "Réservations",
              icon: IconCalendar,
              active: mode === "planning",
              onClick: () => {
                setMode("planning");
                setPlanningSub("calendrier");
              },
            },
            {
              key: "pickup",
              label: "Pick up",
              icon: IconChecklist,
              active: mode === "suivis" && suivisSub === "j1",
              onClick: openPickupsChambres,
            },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.key}
              onClick={t.onClick}
              className={`flex flex-1 flex-col items-center gap-0.5 py-2 text-[10px] font-medium ${
                t.active ? "text-[#8B4531]" : "text-[#666666]"
              }`}
            >
              <Icon />
              {t.label}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
