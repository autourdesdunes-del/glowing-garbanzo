"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  BusEscalation,
  CatalogueItem,
  CatalogueOption,
  CatalogueTarif,
  CatalogueTransfertTarif,
  Client,
  ClientHotel,
  HotelReference,
  Reservation,
  ReservationOption,
  ReservationTarif,
  TransfertTaxe,
} from "@/lib/types";
import { hotelNomPourActivite, matchHotel, matchTransfertTaxe } from "@/lib/hotelHelp";
import { programmeDefautPourActivite } from "@/lib/programmesDefaut";
import {
  CHAMP_SITE_VISITE_CAIRE,
  CHAMPS_REQUIS_PRESETS,
  OPTIONS_PRESETS,
  SITES_CAIRE,
  VEHICULES_TRANSFERT,
} from "@/lib/constants";
import {
  acompteMinimumCaireEnAvion,
  groupeExtraCounts,
  hauteSaisonAttendu,
  isChevalOuChameau,
  isDeuxiemeIleOption,
  isAeroportTransfertHorsHurghada,
  isCaireAeroportTransfert,
  isPlongee,
  isCroisiere,
  estCircuitMerRouge,
  noTaxeTransfert,
  sortiesTaxees,
  SORTIES_HURGHADA_DU_CIRCUIT,
  VILLES_SANS_TAXE_TRANSFERT,
  isDiscouragedBusActivity,
  dureeJoursActivite,
  isTitreLibreActivity,
  isFamilySafariBedouin,
  isGrandEgyptianMuseum,
  isLeCaireEnAvion,
  needsBilletInterneGenerique,
  isMontgolfiereActivity,
  creneauCoucherDeSoleilCible,
  creneauxDisponiblesPour,
  estBaseAvecFormuleCoucherDeSoleil,
  isQuad,
  isSafariMixQuadBuggy,
  prixSafariMixQuadBuggy,
  PRIX_QUAD_MIX,
  PRIX_BUGGY_NORMAL_MIX,
  PRIX_BUGGY_FAMILLE_MIX,
  isSpeedboatPriveMaisonDauphins,
  joursDisponiblesMismatch,
  needsMomentSpeedboat,
  ozireaRepasInclus,
  croisiereOptionDateProposee,
  CROISIERE_OPTION_NOMS,
  CROISIERE_OPTION_PRICING,
  participantsFor,
  cityTourPlancherSupplement,
  isCityTour,
  resaBreakdown,
  resaTotalMontant,
  speedboatIleTitre,
  speedboatIleType,
  SPEEDBOAT_ILES,
  SensTransfertOption,
  transfertSensOptions,
  senseTransfertAeroport,
} from "@/lib/resa";
import { addDays, anneeDatePlausible, fmtAnnulationSuffix, todayStr, weekdayFr } from "@/lib/dates";
import { Field } from "@/components/Field";
import ActivityRedirectAlert from "@/components/ActivityRedirectAlert";
import JourIndisponibleAlert from "@/components/JourIndisponibleAlert";
import AssouanHebergementAlert from "@/components/AssouanHebergementAlert";
import PhotoVolUpload from "@/components/PhotoVolUpload";
import TransfertSensModal from "@/components/TransfertSensModal";
import TitreLibreModal from "@/components/TitreLibreModal";
import CaireAeroportAlert from "@/components/CaireAeroportAlert";
import PlongeeGuideAlert from "@/components/PlongeeGuideAlert";
import CroisiereOptionDateModal from "@/components/CroisiereOptionDateModal";
import {
  baseTitleFor,
  billetAvionTitle,
  CAIRE_MINIBUS_VIP_CHAMP,
  construireRubriquesCatalogue,
  deaccent,
  euros,
  isAdultsOnly,
  isBilletsAvionGenerique,
  isCaireMiniBusBase,
  isCaireMiniBusVip,
  isSpaMassage,
  joursAvant,
  MAISON_DAUPHINS_TEXT,
  MINI_BUS_TEXT,
  MOMENTS_SPEEDBOAT,
  SAFARI_ADULTS_TEXT,
  SPA_HEURES,
  SPA_MINUTES,
  titleWithSuffix,
  VILLES_BILLET_AVION,
} from "@/lib/addActivityWizardHelpers";

type Step =
  | "choix"
  | "specifs"
  | "date"
  | "ile"
  | "moment"
  | "participants"
  | "monte"
  | "tarifs"
  | "options"
  | "reduction"
  | "transfert";

// Libellé exact de la ligne auto-ajoutée dans les Tarifs supplémentaires
// quand un client seul réserve une activité à supplement_solo_actif — garde
// ce même texte partout (effet d'auto-ajout, vérification "déjà ajouté",
// affichage) pour ne jamais créer deux lignes différentes pour la même chose.
const SUPPLEMENT_SOLO_LABEL = "Supplément transfert personne seule";

const STEP_TITLES: Record<Step, string> = {
  choix: "Choisir une activité",
  specifs: "Informations requises",
  date: "Date de l'activité",
  ile: "Choix de l'île",
  moment: "Matin ou après-midi",
  participants: "Nombre de participants",
  monte: "Monte des enfants",
  tarifs: "Tarifs",
  options: "Options supplémentaires",
  reduction: "Réduction / activité offerte",
  transfert: "Taxe de transfert",
};

// Génère le texte "X adulte(s), Y accompagnateur(s)..." utilisé pour
// pré-remplir pax_override dès qu'une composition non standard (accompagnateur,
// enfant 2-3 ans...) est choisie — voir l'effet d'auto-remplissage dans le
// step "participants" plus bas.
function buildPaxOverrideSuggestion(counts: {
  adultes: number;
  enfants: number;
  bebes: number;
  accompagnateurs: number;
  enfants3ans: number;
}): string {
  const parts: string[] = [];
  if (counts.adultes > 0) parts.push(`${counts.adultes} adulte${counts.adultes > 1 ? "s" : ""}`);
  if (counts.enfants > 0) parts.push(`${counts.enfants} enfant${counts.enfants > 1 ? "s" : ""}`);
  if (counts.enfants3ans > 0)
    parts.push(`${counts.enfants3ans} enfant${counts.enfants3ans > 1 ? "s" : ""} 2-3 ans`);
  if (counts.bebes > 0) parts.push(`${counts.bebes} bébé${counts.bebes > 1 ? "s" : ""}`);
  if (counts.accompagnateurs > 0)
    parts.push(`${counts.accompagnateurs} accompagnateur${counts.accompagnateurs > 1 ? "s" : ""}`);
  return parts.join(", ");
}

// Ajouter une nouvelle activité est le moment où il y a le plus de champs à
// remplir d'un coup — une question par écran plutôt que de montrer le
// formulaire complet de ReservationCard. Modifier une activité déjà créée
// continue d'utiliser ce formulaire complet (choix assumé : une fois
// l'activité posée, tout reste modifiable librement depuis un seul écran).
export default function AddActivityWizard({
  client,
  catalogue,
  catalogueTarifs,
  transfertTarifs,
  catalogueOptions,
  hotelHorsHurghada,
  hotelVille,
  clientHotels,
  hotelsRef,
  taxesRef,
  onAddReservation,
  onUpdateReservation,
  onDeleteReservation,
  onAddOption,
  onUpdateOption,
  onDeleteOption,
  onAddTarif,
  onUpdateTarif,
  onDeleteTarif,
  reservations,
  resaOptions,
  resaTarifs,
  onFinish,
  onCancel,
  onBusEscalation,
  onJourEscalation,
  onAssouanVerification,
  editReservationId,
  onSuggestAcompte,
}: {
  client: Client;
  catalogue: CatalogueItem[];
  catalogueTarifs: Record<string, CatalogueTarif[]>;
  transfertTarifs: Record<string, CatalogueTransfertTarif[]>;
  catalogueOptions: Record<string, CatalogueOption[]>;
  hotelHorsHurghada?: boolean;
  hotelVille?: string;
  // Résolution date-par-date de l'hôtel effectif pour un circuit
  // multi-hôtels — hotelHorsHurghada/hotelVille ci-dessus restent calculés
  // une seule fois pour tout le séjour (client.hotel, vide par design en
  // circuit) et servent de repli tant que ces deux props ne sont pas
  // fournies ou que la date de l'activité n'est pas encore choisie.
  clientHotels?: ClientHotel[];
  hotelsRef?: HotelReference[];
  taxesRef?: TransfertTaxe[];
  // reservationId est désormais null au moment de la demande — l'activité
  // n'est plus créée avant que la Direction/Sylvie ait tranché (voir
  // isDiscouragedBusActivity/isFamilySafariBedouin plus bas) : on ne veut
  // plus qu'une escalade "en attente" reste sans conséquence pendant que
  // l'activité tourne déjà normalement dans le dossier.
  onBusEscalation: (nomActivite: string, reservationId: string | null) => Promise<void>;
  onJourEscalation: (
    nomActivite: string,
    reservationId: string,
    dateChoisie: string,
    jourChoisi: string,
    joursDisponibles: string[]
  ) => Promise<void>;
  onAssouanVerification: (nomActivite: string, reservationId: string) => Promise<void>;
  onAddReservation: (opts?: { skipAvoirPrompt?: boolean }) => Promise<string | null>;
  onUpdateReservation: (id: string, patch: Partial<Reservation>) => void;
  onDeleteReservation: (id: string) => void;
  onAddOption: (resaId: string, seed?: { nom: string; prix: number; quantite?: number; prix_compte_ailleurs?: boolean; verrouille?: boolean }) => void;
  onUpdateOption: (resaId: string, optId: string, patch: Partial<ReservationOption>) => void;
  onDeleteOption: (resaId: string, optId: string) => void;
  onAddTarif: (resaId: string, seed?: { label: string; pu: number; quantite?: number }) => void;
  onUpdateTarif: (resaId: string, tarifId: string, patch: Partial<ReservationTarif>) => void;
  onDeleteTarif: (resaId: string, tarifId: string) => void;
  reservations: Reservation[];
  resaOptions: Record<string, ReservationOption[]>;
  resaTarifs: Record<string, ReservationTarif[]>;
  // Reçoit l'id de la réservation qui vient d'être finalisée (prix connu) —
  // utilisé côté ClientDetail pour proposer d'y appliquer un avoir
  // automatiquement une fois le montant réel connu, pas avant.
  onFinish: (reservationId: string) => void;
  onCancel: () => void;
  // Ouvre le pas-à-pas directement sur une activité déjà existante (édition
  // depuis la fiche client) au lieu de partir de "choix" — les étapes
  // relisent alors les vraies valeurs de cette réservation, comme une
  // création, plutôt que le gros formulaire d'édition d'un seul bloc.
  editReservationId?: string;
  // Pré-remplit l'acompte au minimum requis quand "Le Caire en avion" vient
  // d'être ajouté (voir le pop-up juste avant onFinish plus bas) —
  // undefined si l'acompte est déjà validé, ou hors contexte "nouveau
  // client"/"nouvelle activité" (édition d'une activité existante).
  onSuggestAcompte?: (montant: number) => void;
}) {
  const [step, setStep] = useState<Step>("choix");
  const [draftId, setDraftId] = useState<string | null>(editReservationId ?? null);
  const [catalogueSearch, setCatalogueSearch] = useState("");
  const [catalogueToutVoir, setCatalogueToutVoir] = useState(false);
  const [customName, setCustomName] = useState("");
  // Une activité personnalisée doit être rattachée à une activité existante
  // du catalogue pour compter dans les statistiques (marges, top des
  // ventes…) qui se calculent par catalogue_item_id.
  const [customLinkId, setCustomLinkId] = useState("");
  const [creating, setCreating] = useState(false);
  const [pendingRedirect, setPendingRedirect] = useState<{
    item: CatalogueItem;
    kind: "bus" | "safari";
  } | null>(null);
  // Bloque réellement l'ajout de l'activité tant que la Direction/Sylvie n'a
  // pas tranché — avant, l'activité était créée tout de suite et l'escalade
  // ne servait qu'à signaler, sans jamais rien empêcher (vécu : des
  // escalades qui restaient "en attente" indéfiniment sans que ça ne change
  // rien pour le client, l'activité étant déjà en place).
  const [pendingBusStatus, setPendingBusStatus] = useState<{
    nomActivite: string;
    statut: "en_attente" | "refusee";
    message: string;
  } | null>(null);
  const [checkingBusEscalation, setCheckingBusEscalation] = useState(false);
  const [pendingSensTransfert, setPendingSensTransfert] = useState<CatalogueItem | null>(null);
  const [pendingTitreLibre, setPendingTitreLibre] = useState<CatalogueItem | null>(null);
  const [pendingCaireAeroport, setPendingCaireAeroport] = useState<CatalogueItem | null>(null);
  const [pendingPlongeeGuide, setPendingPlongeeGuide] = useState<CatalogueItem | null>(null);
  // Option de croisière (Montgolfière, Abu Simbel, transfert) dont la date
  // reste à faire valider par la conseillère avant de créer sa carte séparée.
  const [pendingCroisiereOption, setPendingCroisiereOption] = useState<{
    optionNom: string;
    dateProposee: string;
  } | null>(null);
  // Alerte (pas un blocage dur, demande de Mélanie 2026-11-30) rappelant de
  // demander le poids des participants dès qu'on ajoute l'option
  // "Parachute" — incident réel avec 2 personnes à 180kg à elles deux.
  const [alertePoidsParachute, setAlertePoidsParachute] = useState(false);
  const [validationError, setValidationError] = useState(false);
  const [showPaxOverride, setShowPaxOverride] = useState(false);
  // Mémorise, par réservation, le dernier texte pax_override généré
  // automatiquement — permet de continuer à régénérer tant que l'employée n'a
  // pas tapé autre chose elle-même, sans jamais écraser un texte déjà tapé à
  // la main (y compris en réouvrant une activité existante).
  const autoPaxOverrideRef = useRef<Record<string, string>>({});
  // Petite note libre affichée en badge à côté du titre de l'activité,
  // partout où elle apparaît (Itinéraire, Réservations, Suivis...) — champ
  // déjà existant (info_importante), jamais éditable depuis ce pop-up avant
  // ce bouton.
  const [showInfoImportanteInput, setShowInfoImportanteInput] = useState(false);
  // Programme détaillé jour par jour, propre à cette réservation (ex.
  // circuit Louxor 2 jours avec horaires) — texte libre multi-lignes,
  // distinct du badge court info_importante (Mélanie, 2026-09-19).
  const [showProgrammeInput, setShowProgrammeInput] = useState(false);
  // Deux relances Hossam distinctes pour "Le Caire en avion" : une première
  // fois quand la date est saisie (pour vérifier la dispo avant de
  // continuer), une seconde au moment de finaliser l'activité (filet de
  // sécurité si la première a été zappée). Chacune ne se déclenche qu'une
  // fois par ouverture du wizard.
  const [hossamPopup, setHossamPopup] = useState<null | "premiere" | "finale">(null);
  const [hossamAskedPremiere, setHossamAskedPremiere] = useState(false);
  const [hossamAskedFinale, setHossamAskedFinale] = useState(false);
  const [hossamUrgentAlert, setHossamUrgentAlert] = useState(false);
  // Info sur l'acompte minimum requis pour "Le Caire en avion" — ne se
  // déclenche que sur un vrai ajout (jamais en édition d'une activité déjà
  // en place, où l'acompte a déjà pu être traité) et une seule fois par
  // ouverture du wizard.
  const [acompteMinInfo, setAcompteMinInfo] = useState(false);
  const [acompteMinAsked, setAcompteMinAsked] = useState(false);
  // La date choisie peut tomber hors des jours disponibles du catalogue —
  // une fois que l'employée a répondu (changer / demander l'autorisation)
  // pour CETTE date précise, on ne la rembête pas une deuxième fois tant
  // qu'elle ne choisit pas une autre date tout aussi hors-jours.
  const [jourAlertOpen, setJourAlertOpen] = useState(false);
  const [jourAcceptedDate, setJourAcceptedDate] = useState<string | null>(null);
  const [assouanAlertOpen, setAssouanAlertOpen] = useState(false);
  const [assouanInfoSent, setAssouanInfoSent] = useState(false);
  // Une activité personnalisée garde le titre tapé à la main — on ne le
  // recalcule jamais automatiquement (île / moment / créneau / nb de
  // chevaux) dans ce cas, contrairement aux activités venant du catalogue.
  const [isCustomFlow, setIsCustomFlow] = useState(false);

  const r = reservations.find((x) => x.id === draftId) || null;

  // Sans ça, hotelHorsHurghada/hotelVille (calculés une fois pour tout le
  // séjour depuis client.hotel, vide par design en circuit multi-hôtels)
  // considéraient TOUJOURS un client en circuit comme "sur Hurghada" — la
  // taxe de transfert n'était jamais suggérée/signalée manquante pour une
  // activité au Caire, à Louxor... Recalcule depuis l'étape du circuit
  // active à LA DATE de cette activité précise dès qu'elle est connue.
  // Un circuit commence au Caire et se termine par trois sorties à
  // Hurghada : c'est l'hôtel de la DERNIÈRE date qui porte la taxe, pas
  // celui du premier jour (qui est au Caire, donc jamais taxé).
  const dateHotelEffective =
    r && estCircuitMerRouge(r.nom_activite) ? r.date_fin || r.date_debut : r?.date_debut;
  const hotelNomEffectif =
    clientHotels && clientHotels.length > 0 && dateHotelEffective
      ? hotelNomPourActivite(clientHotels, dateHotelEffective, client.hotel)
      : client.hotel;
  // hotelsRef est parfois passé vide ([]) plutôt qu'omis (QuickAddClient,
  // GuidedActivityModal) — un tableau vide reste "truthy" en JS, donc un
  // simple `hotelsRef ? ... : hotelHorsHurghada` retombait toujours sur la
  // branche "correspondance trouvée dans hotelsRef" (qui échoue avec un
  // tableau vide, donc hotelMatchEffectif = null) au lieu d'utiliser le
  // prop hotelHorsHurghada déjà calculé par l'appelant — un client dont
  // l'hôtel n'est pas sur Hurghada se voyait alors afficher à tort
  // "✔️ Cet hôtel est bien situé sur Hurghada" et aucune taxe de transfert
  // suggérée.
  const hotelsRefUtilisable = hotelsRef && hotelsRef.length > 0;
  const hotelMatchEffectif = hotelsRefUtilisable ? matchHotel(hotelNomEffectif, hotelsRef) : null;
  const hotelVilleEffectif = hotelsRefUtilisable ? hotelMatchEffectif?.ville || hotelVille : hotelVille;
  // Destinations lointaines (Caire, Louxor, Assouan, Siwa, Alexandrie, Marsa
  // Alam) : jamais de taxe de transfert, même quand l'hôtel n'est pas "sur
  // Hurghada" — ce ne sont pas des allers-retours facturés depuis Hurghada
  // mais des séjours/excursions à part entière (même logique que le numéro
  // de chambre non requis pour ces villes, voir VILLES_CHAMBRE_NON_REQUISE
  // dans infosManquantes.ts). La taxe ne concerne que les hôtels proches
  // mais hors de la bande Hurghada (Sahl Hasheesh, Makadi, El Gouna,
  // Soma Bay, Safaga, El Qoseir…).
  const villeSansTaxeTransfert = !!hotelVilleEffectif && VILLES_SANS_TAXE_TRANSFERT.some(
    (v) => v.trim().toLowerCase() === hotelVilleEffectif.trim().toLowerCase()
  );
  const hotelHorsHurghadaEffectif =
    !villeSansTaxeTransfert &&
    (hotelsRefUtilisable ? !!hotelMatchEffectif && !hotelMatchEffectif.sur_hurghada : hotelHorsHurghada);
  const options = draftId ? resaOptions[draftId] || [] : [];
  const tarifs = draftId ? resaTarifs[draftId] || [] : [];
  const catalogueItem = r?.catalogue_item_id ? catalogue.find((a) => a.id === r.catalogue_item_id) : null;
  const champsRequis = catalogueItem?.champs_requis_liste || [];
  // "Matin / Après-midi" est maintenant géré par une vraie étape moment
  // (voir needsMomentSpeedboat) plutôt qu'une case à cocher générique — ne
  // plus la redemander séparément si l'activité passe par cette étape.
  const champsRequisPersonnalises = champsRequis.filter(
    (c) =>
      !(CHAMPS_REQUIS_PRESETS as readonly string[]).includes(c) &&
      !(needsMomentSpeedboat(catalogueItem?.nom || "") && c.toLowerCase().includes("matin")) &&
      // "Créneau souhaité" spa/massage : remplacé par le menu déroulant
      // d'horaire de l'étape "date" (voir isSpa plus bas), pas une case à
      // cocher qui ne capture aucune vraie valeur.
      !(isSpaMassage(catalogueItem?.nom || "") && c.toLowerCase().includes("créneau"))
  );
  const catTarifs = catalogueItem ? catalogueTarifs[catalogueItem.id] || [] : [];
  const catTransfertTarifs = catalogueItem ? transfertTarifs[catalogueItem.id] || [] : [];
  const isTransfert = catalogueItem?.categorie === "Transfert" && catTransfertTarifs.length > 0;
  // Ne proposer que les zones réellement configurées pour cette activité —
  // la liste globale ZONES_TRANSFERT sert au catalogue à définir plusieurs
  // zones (ex. transferts aéroport Hurghada/Sahl Hasheesh/Makadi...), mais
  // un trajet point-à-point (ex. Transfert privatif Hurghada - Louxor) n'a
  // qu'une seule zone pertinente : pas besoin d'afficher les autres.
  const zonesTransfertDisponibles = Array.from(new Set(catTransfertTarifs.map((t) => t.zone))).filter(
    Boolean
  );
  const catOptions = catalogueItem ? catalogueOptions[catalogueItem.id] || [] : [];

  const nbEnfantsParticipants = r ? participantsFor(r, client).nbEnf : 0;
  const showMonteStep =
    !!catalogueItem && isChevalOuChameau(catalogueItem.nom) && nbEnfantsParticipants > 0;
  const showChevalPaxHint = showMonteStep;
  const showQuadPaxHint =
    !!catalogueItem && isQuad(catalogueItem.nom) && (nbEnfantsParticipants > 0 || client.ados_presents);
  const showPaxHint = showChevalPaxHint || showQuadPaxHint;

  // Dès qu'une composition non standard est choisie (accompagnateur, enfant
  // 2-3 ans, ou les cas cheval/quad déjà signalés par showPaxHint), coche
  // automatiquement "Écrire moi-même le texte affiché" et pré-remplit avec le
  // texte correspondant aux effectifs actuels, sans jamais écraser un texte
  // déjà tapé à la main (voir autoPaxOverrideRef).
  useEffect(() => {
    if (!r || r.participants_mode !== "custom") return;
    const shouldAutoFill =
      r.participants_accompagnateurs > 0 || r.participants_enfants_3ans > 0 || showPaxHint;
    if (!shouldAutoFill) return;
    const suggestion = buildPaxOverrideSuggestion({
      adultes: r.participants_adultes,
      enfants: r.participants_enfants,
      bebes: r.participants_bebes,
      accompagnateurs: r.participants_accompagnateurs,
      enfants3ans: r.participants_enfants_3ans,
    });
    if (!suggestion) return;
    const lastAuto = autoPaxOverrideRef.current[r.id];
    const safeToOverwrite = r.pax_override === "" || r.pax_override === lastAuto;
    if (!safeToOverwrite) return;
    autoPaxOverrideRef.current[r.id] = suggestion;
    if (r.pax_override !== suggestion) onUpdateReservation(r.id, { pax_override: suggestion });
    if (!showPaxOverride) setShowPaxOverride(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    r?.id,
    r?.participants_mode,
    r?.participants_adultes,
    r?.participants_enfants,
    r?.participants_bebes,
    r?.participants_accompagnateurs,
    r?.participants_enfants_3ans,
    r?.pax_override,
    showPaxHint,
  ]);

  // Pour les transferts aéroport (et autres activités où le numéro de vol
  // du CLIENT est demandé), l'étape "Informations requises" n'a de sens
  // qu'une fois la date connue — on la déplace donc après plutôt qu'avant.
  const specifsApresDate = champsRequis.includes("Vol & horaire");
  // Si "Matin / Après-midi" est le seul champ requis, il est maintenant
  // couvert par l'étape "moment" (voir plus bas) — l'étape "Informations
  // requises" ne doit alors pas s'afficher vide.
  const hasSpecifsAAfficher =
    champsRequisPersonnalises.length > 0 ||
    champsRequis.some((c) => (CHAMPS_REQUIS_PRESETS as readonly string[]).includes(c));
  const steps: Step[] = ["choix"];
  if (hasSpecifsAAfficher && !specifsApresDate) steps.push("specifs");
  steps.push("date");
  if (specifsApresDate) steps.push("specifs");
  if (catalogueItem && speedboatIleType(catalogueItem.nom)) steps.push("ile");
  if (catalogueItem && needsMomentSpeedboat(catalogueItem.nom)) steps.push("moment");
  steps.push("participants");
  if (showMonteStep) steps.push("monte");
  steps.push("tarifs", "options", "reduction");
  // Un transfert déjà tarifé par zone (ex. transfert aéroport Sahl
  // Hasheesh/Makadi...) inclut déjà le supplément lié à l'éloignement de
  // Hurghada dans son prix — pas la peine de redemander une "taxe de
  // transfert" en plus, qui ferait doublon avec ce supplément (demande de
  // Mélanie du 2026-10-12).
  if (!isTransfert) steps.push("transfert");
  const stepIndex = steps.indexOf(step);

  // Édition d'une activité existante : on saute directement l'étape
  // "choix" (déjà tranchée) pour atterrir sur la première vraie étape.
  useEffect(() => {
    if (editReservationId && step === "choix" && steps.length > 1) {
      setStep(steps[1]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Hôtel hors Hurghada (Sahl Hasheesh, Makadi, El Gouna, Safaga, Soma
  // Bay…) : pré-remplit automatiquement la taxe de transfert conseillée dès
  // l'arrivée sur cette étape, plutôt que de laisser 0€ par défaut — sans
  // ça, l'employée oublie régulièrement de la remplir. Ne touche jamais un
  // montant déjà saisi (à la main ou lors d'un passage précédent).
  useEffect(() => {
    if (step !== "transfert" || !r || r.transfert_inclus || r.transfert_montant) return;
    if (!hotelHorsHurghadaEffectif || !hotelVilleEffectif) return;
    const { nbAd, nbEnf } = participantsFor(r, client);
    const taxe = matchTransfertTaxe(taxesRef ?? [], hotelVilleEffectif, nbAd, nbEnf);
    if (taxe.type === "montant" && taxe.montant > 0) {
      // Un circuit porte trois sorties au départ de Hurghada, donc trois
      // fois la taxe de la zone (voir sortiesTaxees).
      const montant = taxe.montant * sortiesTaxees(catalogueItem?.nom || r.nom_activite);
      onUpdateReservation(r.id, { transfert_montant: montant });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, r?.id, r?.transfert_inclus, r?.transfert_montant, hotelHorsHurghadaEffectif, hotelVilleEffectif]);

  // Certaines activités "déjà sur place"/sur mesure (Caire, Louxor) ont
  // toujours le même déroulé — pré-remplit automatiquement le programme
  // propre à ce client (programme_personnalise) avec le texte standard dès
  // que l'activité (et, si besoin, le site du Caire choisi) sont connus,
  // au lieu de laisser l'employée cliquer "+ Ajouter un programme" et tout
  // retaper à chaque fois (demande de Mélanie, 2026-10-29). Ne touche
  // jamais un programme déjà rempli (saisi à la main ou lors d'un passage
  // précédent) — voir programmeDefautPourActivite dans programmesDefaut.ts,
  // volontairement séparé du Catalogue/flyer.
  useEffect(() => {
    if (!r || r.programme_personnalise.trim() || !r.nom_activite) return;
    const texte = programmeDefautPourActivite(r.nom_activite, r.site_caire);
    if (texte) onUpdateReservation(r.id, { programme_personnalise: texte });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r?.id, r?.programme_personnalise, r?.site_caire, r?.nom_activite]);

  // Client seul sur une activité où l'agence organise elle-même le
  // transfert (chameau, cheval, city tour, Aqua Park, spa, Mini Egypt,
  // parachute — voir supplement_solo_actif) : ajoute automatiquement la
  // ligne de supplément dans les Tarifs supplémentaires dès que la
  // condition est réunie, plutôt que de compter sur l'employée pour y
  // penser (jamais retiré automatiquement si les participants changent
  // ensuite — l'employée garde la main pour la supprimer elle-même).
  useEffect(() => {
    if (!r || !catalogueItem?.supplement_solo_actif) return;
    // Sur un City tour, le client seul paie déjà le tarif de 2 personnes
    // (voir cityTourPlancherSupplement) — le supplément transfert solo
    // n'a plus lieu d'être en plus, il est déjà couvert par ce prix
    // plancher (demande de Mélanie, 2026-10-18).
    if (isCityTour(catalogueItem.nom)) return;
    const { nbAd, nbEnf, nbBebe, nbAcc } = participantsFor(r, client);
    const solo = nbAd + nbEnf + nbBebe === 1 && nbAcc === 0;
    if (!solo) return;
    const dejaAjoute = tarifs.some((t) => t.label === SUPPLEMENT_SOLO_LABEL);
    if (!dejaAjoute) {
      onAddTarif(r.id, {
        label: SUPPLEMENT_SOLO_LABEL,
        pu: catalogueItem.supplement_solo_prix,
        quantite: 1,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    r?.id,
    r?.participants_mode,
    r?.participants_adultes,
    r?.participants_enfants,
    r?.participants_bebes,
    r?.participants_accompagnateurs,
    client.adultes,
    client.enfants,
    client.bebes,
    catalogueItem?.id,
    tarifs.length,
  ]);

  // Transfert privatif : le véhicule se déduit du nombre de voyageurs
  // (voiture jusqu'à 3, van au-delà), il n'a pas à être choisi à la main —
  // une famille de cinq laissée sur « Voiture » se facturait au tarif
  // voiture (160 € au lieu de 185 € sur Hurghada – Le Caire). Pré-rempli
  // seulement s'il est encore vide : un choix fait par l'employée n'est
  // jamais écrasé.
  useEffect(() => {
    if (!r || !isTransfert || r.vehicule_transfert) return;
    const { nbAd, nbEnf, nbBebe, nbAcc } = participantsFor(r, client);
    const personnes = nbAd + nbEnf + nbBebe + nbAcc;
    if (personnes === 0) return;
    const vehicule = personnes > 3 ? VEHICULES_TRANSFERT[1] : VEHICULES_TRANSFERT[0];
    const zone = r.zone_transfert || (zonesTransfertDisponibles.length === 1 ? zonesTransfertDisponibles[0] : "");
    const match = zone ? catTransfertTarifs.find((t) => t.zone === zone && t.vehicule === vehicule) : undefined;
    onUpdateReservation(r.id, {
      vehicule_transfert: vehicule,
      ...(zone && !r.zone_transfert ? { zone_transfert: zone } : {}),
      ...(match ? { tarif_mode: "groupe" as const, prix_groupe_base: match.prix } : {}),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r?.id, isTransfert, r?.vehicule_transfert, r?.participants_mode, r?.participants_adultes, r?.participants_enfants, r?.participants_bebes, client.adultes, client.enfants, client.bebes]);

  const startFromCatalogue = async (
    item: CatalogueItem,
    nomActiviteOverride?: string
  ): Promise<string | null> => {
    if (creating) return null;
    setCreating(true);
    setIsCustomFlow(false);
    const id = await onAddReservation();
    if (id) {
      onUpdateReservation(id, {
        // Passer par un 2e onUpdateReservation juste après celui-ci pour
        // ajouter le sens du transfert créerait une course : les deux
        // patches partent en parallèle vers Supabase et celui qui répond en
        // dernier écrase l'autre — d'où l'override intégré ici, dans le
        // même appel.
        nom_activite: nomActiviteOverride || item.nom,
        catalogue_item_id: item.id,
        pu_adulte: item.pu_adulte,
        pu_enfant: item.pu_enfant,
        pu_bebe: item.pu_bebe,
        pu_accompagnateur: item.pu_accompagnateur,
        pu_enfant_3ans: item.pu_enfant_3ans,
        pu_enfant_3ans_age: item.pu_enfant_3ans_age,
        tarif_mode: item.tarif_mode,
        prix_groupe_base: item.prix_groupe_base,
        prix_groupe_extra1: item.prix_groupe_extra1,
        prix_groupe_extra_enfant: item.prix_groupe_extra_enfant,
        horaire_approx: item.horaire_approx,
        inclus: (item.inclus_liste || []).join(", ") || item.inclus,
        non_inclus: item.non_inclus,
        a_prevoir: item.a_prevoir,
        point_rdv: item.point_rdv,
        photo_path: item.photo_path,
        transfert_inclus: !hotelHorsHurghadaEffectif,
        // Signalé dès la création plutôt que d'attendre que la carte soit
        // ouverte une première fois (ReservationCard ne monte, et donc son
        // useEffect de secours ne tourne, que lorsque l'activité est
        // dépliée) — sinon l'activité n'apparaîtrait pas tout de suite dans
        // le tableau des billets d'avion. "Le Caire en avion" est inclus ici
        // aussi (pas seulement via le pop-up "Avez-vous prévenu Hossam ?"
        // plus bas) — ce pop-up ne se déclenchait pas de façon fiable dans
        // certains cas jamais totalement isolés (vécu sur Manon DALLA COSTA
        // puis Sabrina ROCQ, billet_requis resté à false malgré une
        // activité fraîchement créée), laissant l'activité invisible dans
        // Suivis > Billets d'avion sans que personne ne puisse y ajouter le
        // billet une fois reçu.
        billet_requis: needsBilletInterneGenerique(item.nom) || isLeCaireEnAvion(item.nom),
        // La colonne "moment" est NOT NULL avec une contrainte CHECK
        // ('Matin'/'Après-midi'/'Journée'/'Plusieurs jours') — jamais de
        // chaîne vide, sinon la sauvegarde échoue silencieusement (l'écran
        // reste optimiste mais rien ne persiste). "Journée" sert de valeur
        // neutre pour les activités qui n'ont pas de moment à choisir ; la
        // validation de l'étape "moment" la traite comme "pas encore choisi".
        moment: "Journée",
        ile_selectionnee: "",
        ile_selectionnee_2: "",
      });
      setDraftId(id);
      setValidationError(false);
      const champsItem = item.champs_requis_liste || [];
      // Même logique que hasSpecifsAAfficher plus haut — sinon "Matin /
      // Après-midi" comme seul champ requis (ex. Seascope, maintenant géré
      // par l'étape "moment") pointait vers une étape "specifs" absente du
      // tableau steps[], cassant la navigation (indexOf renvoyait -1).
      const champsItemPersonnalises = champsItem.filter(
        (c) =>
          !(CHAMPS_REQUIS_PRESETS as readonly string[]).includes(c) &&
          !(needsMomentSpeedboat(item.nom) && c.toLowerCase().includes("matin")) &&
          !(isSpaMassage(item.nom) && c.toLowerCase().includes("créneau"))
      );
      const hasSpecifsItem =
        champsItemPersonnalises.length > 0 ||
        champsItem.some((c) => (CHAMPS_REQUIS_PRESETS as readonly string[]).includes(c));
      setStep(hasSpecifsItem && !champsItem.includes("Vol & horaire") ? "specifs" : "date");
    }
    setCreating(false);
    return id;
  };

  const startCustom = async () => {
    if (creating || !customName.trim() || !customLinkId) return;
    setCreating(true);
    setIsCustomFlow(true);
    const linked = catalogue.find((a) => a.id === customLinkId);
    const id = await onAddReservation();
    if (id) {
      onUpdateReservation(id, {
        nom_activite: customName.trim(),
        catalogue_item_id: customLinkId,
        transfert_inclus: !hotelHorsHurghadaEffectif,
        // Voir le commentaire équivalent dans startFromCatalogue.
        moment: "Journée",
        ile_selectionnee: "",
        ile_selectionnee_2: "",
      });
      setDraftId(id);
      setValidationError(false);
      const champsLinked = linked?.champs_requis_liste || [];
      const champsLinkedPersonnalises = champsLinked.filter(
        (c) =>
          !(CHAMPS_REQUIS_PRESETS as readonly string[]).includes(c) &&
          !(needsMomentSpeedboat(linked?.nom || "") && c.toLowerCase().includes("matin")) &&
          !(isSpaMassage(linked?.nom || "") && c.toLowerCase().includes("créneau"))
      );
      const hasSpecifsLinked =
        champsLinkedPersonnalises.length > 0 ||
        champsLinked.some((c) => (CHAMPS_REQUIS_PRESETS as readonly string[]).includes(c));
      setStep(hasSpecifsLinked && !champsLinked.includes("Vol & horaire") ? "specifs" : "date");
    }
    setCreating(false);
  };

  const cancel = () => {
    // En édition, la réservation existait déjà avant d'ouvrir le pas-à-pas —
    // "Annuler" doit fermer sans la supprimer, contrairement à une création
    // abandonnée en cours de route.
    if (draftId && !editReservationId) onDeleteReservation(draftId);
    setDraftId(null);
    setStep("choix");
    setCustomName("");
    setCustomLinkId("");
    setValidationError(false);
    setIsCustomFlow(false);
    onCancel();
  };

  const goBack = () => {
    setValidationError(false);
    const idx = steps.indexOf(step);
    if (idx > 0) setStep(steps[idx - 1]);
  };

  const wrap = (children: React.ReactNode) => (
    <div className="rounded-md border border-[#666666]/20 bg-white p-4">
      <div className="mb-3 flex items-center justify-between">
        <p className="text-sm font-semibold text-[#171717]">{STEP_TITLES[step]}</p>
        <span className="text-xs text-neutral-400">
          Étape {stepIndex + 1}/{steps.length}
        </span>
      </div>
      {r && step !== "choix" && (
        <p className="mb-3 text-sm text-neutral-500">
          {r.nom_activite}
          {r.horaire_souhaite ? ` (${r.horaire_souhaite})` : ""}
        </p>
      )}
      {children}
    </div>
  );

  const navButtons = (goNext: () => void, nextLabel: string) => (
    <div className="mt-4 flex items-center gap-2">
      <button
        type="button"
        onClick={step === "specifs" || step === "date" ? cancel : goBack}
        className="rounded-md border border-[#eaeaea] px-3 py-2 text-sm text-[#666666] hover:bg-[#fafafa]"
      >
        {step === "specifs" || step === "date" ? "Annuler" : "Précédent"}
      </button>
      <button
        type="button"
        onClick={goNext}
        className="flex-1 rounded-md bg-[#171717] px-3 py-2 text-sm font-medium text-white hover:opacity-90"
      >
        {nextLabel}
      </button>
      {editReservationId && (
        // "Annuler" en édition ferme sans rien supprimer (comportement
        // volontaire, voir cancel()) — jusqu'ici, une fois en train de
        // MODIFIER une activité (le geste naturel pour compléter une
        // activité Brouillon incomplète), aucun bouton ne permettait de la
        // supprimer sans d'abord tout fermer pour retrouver l'icône 🗑 de la
        // fenêtre résumé (Mélanie, 2026-09-20).
        <button
          type="button"
          onClick={async () => {
            await onDeleteReservation(editReservationId);
            onCancel();
          }}
          title="Supprimer définitivement cette activité"
          className="shrink-0 text-xs text-red-600 hover:underline"
        >
          Supprimer
        </button>
      )}
    </div>
  );

  if (step === "choix") {
    const rechercheNette = deaccent(catalogueSearch.trim()).toLowerCase();
    // Mot par mot plutôt qu'une seule sous-chaîne : "transfert assouan" doit
    // retrouver "Transfert privatif Assouan..." même si l'ordre ou les mots
    // exacts diffèrent (ex. "le caire mini bus" doit quand même retrouver
    // "Le Caire en mini-bus") — chaque mot tapé doit juste apparaître
    // quelque part dans le nom, peu importe l'ordre. toLowerCase() est
    // indispensable : deaccent() ne fait qu'enlever les accents, les noms du
    // catalogue sont en Majuscules et la recherche tapée est en minuscules.
    const motsRecherche = rechercheNette.split(/\s+/).filter(Boolean);
    // Un brouillon (pas encore validé côté Catalogue) ne doit jamais être
    // réservable sur un vrai client — même règle que le Générateur de
    // programme (generatorProgram.ts) et la sélection "Tout voir" du
    // catalogue lui-même, seul ce picker-ci l'oubliait.
    const catalogueValide = catalogue.filter((a) => a.valide);
    const catalogueFiltre =
      motsRecherche.length > 0
        ? catalogueValide
            .filter((a) => {
              const nomNormalise = deaccent(a.nom).toLowerCase();
              return motsRecherche.every((m) => nomNormalise.includes(m));
            })
            .sort((a, b) => a.nom.localeCompare(b.nom))
        : [];
    const groupesCatalogue = catalogueToutVoir ? construireRubriquesCatalogue(catalogueValide) : [];

    // Regroupe les vérifications qui suivent l'avertissement Caire (sens du
    // transfert, titre libre, ou création directe) — utilisé à la fois pour
    // les items qui n'ont pas besoin de cet avertissement et pour le bouton
    // "Continuer quand même" de la modale.
    const proceedAfterCaireCheck = (a: CatalogueItem) => {
      if (transfertSensOptions(a.nom).length > 0) {
        setPendingSensTransfert(a);
      } else if (isTitreLibreActivity(a.nom)) {
        setPendingTitreLibre(a);
      } else {
        startFromCatalogue(a);
      }
    };

    // Regarde l'escalade la plus récente pour ce couple client/activité :
    // "en attente" ou "refusée" bloque l'ajout (voir pendingBusStatus),
    // "validée" laisse passer directement, rien du tout affiche l'alerte de
    // redirection habituelle.
    const checkBusEscalation = async (nomActivite: string): Promise<BusEscalation | null> => {
      const supabase = createClient();
      const { data } = await supabase
        .from("bus_escalations")
        .select("*")
        .eq("client_id", client.id)
        .eq("nom_activite", nomActivite)
        .order("created_at", { ascending: false })
        .limit(1);
      return ((data as BusEscalation[]) || [])[0] || null;
    };

    const activiteBouton = (a: CatalogueItem) => (
      <button
        key={a.id}
        type="button"
        disabled={creating || checkingBusEscalation}
        onClick={async () => {
          const kind: "bus" | "safari" | null = isDiscouragedBusActivity(a.nom)
            ? "bus"
            : isFamilySafariBedouin(a.nom) && isAdultsOnly(client)
              ? "safari"
              : null;
          if (kind) {
            setCheckingBusEscalation(true);
            const latest = await checkBusEscalation(a.nom);
            setCheckingBusEscalation(false);
            if (latest?.statut === "en_attente") {
              setPendingBusStatus({ nomActivite: a.nom, statut: "en_attente", message: "" });
            } else if (latest?.statut === "refusee") {
              setPendingBusStatus({
                nomActivite: a.nom,
                statut: "refusee",
                message: latest.resolu_message,
              });
            } else if (latest?.statut === "validee") {
              proceedAfterCaireCheck(a);
            } else {
              setPendingRedirect({ item: a, kind });
            }
          } else if (isCaireAeroportTransfert(a.nom)) {
            setPendingCaireAeroport(a);
          } else if (isPlongee(a.nom)) {
            setPendingPlongeeGuide(a);
          } else {
            proceedAfterCaireCheck(a);
          }
        }}
        className="block w-full rounded-md border border-neutral-200 bg-white px-3 py-2 text-left text-sm hover:border-[#171717] disabled:opacity-50"
      >
        <span className="block font-medium text-[#171717]">{a.nom}</span>
      </button>
    );

    return wrap(
      <>
        {pendingBusStatus && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
            <div className="w-full max-w-md rounded-lg border-2 border-red-600 bg-white p-5 shadow-xl">
              <h2 className="font-heading text-base font-semibold text-red-600">
                {pendingBusStatus.nomActivite}
              </h2>
              <p className="mt-2 text-sm text-[#171717]">
                {pendingBusStatus.statut === "en_attente"
                  ? "Une demande a déjà été envoyée à la Direction/Sylvie pour cette activité et ce client — impossible de l'ajouter tant qu'elle n'a pas été validée. Tu seras prévenu(e) dès que c'est traité."
                  : "La Direction/Sylvie a refusé cette demande pour cette activité et ce client — impossible de l'ajouter telle quelle. Rediscute-en directement avec elle si la situation a changé."}
              </p>
              {pendingBusStatus.message && (
                <p className="mt-2 rounded-md bg-neutral-50 p-3 text-sm text-[#171717]">
                  « {pendingBusStatus.message} »
                </p>
              )}
              <button
                type="button"
                onClick={() => setPendingBusStatus(null)}
                className="mt-4 w-full rounded-md bg-[#171717] px-3 py-2 text-sm font-medium text-white hover:opacity-90"
              >
                Fermer
              </button>
            </div>
          </div>
        )}
        {pendingRedirect && (
          <ActivityRedirectAlert
            nomActivite={pendingRedirect.item.nom}
            warningText={
              pendingRedirect.kind === "bus"
                ? "Merci d'essayer de rediriger les clients vers l'excursion en mini-bus."
                : "Cette activité est pensée pour les familles avec enfants, merci de rediriger les clients vers l'excursion quad ou l'excursion buggy ou, si possible, safari mix (minimum 3 pers.)."
            }
            copyText={pendingRedirect.kind === "bus" ? MINI_BUS_TEXT : SAFARI_ADULTS_TEXT}
            proceedLabel={
              pendingRedirect.kind === "bus"
                ? "Les clients ne souhaitent pas la formule en mini-bus (envoyer à valider)"
                : "Les clients préfèrent quand même le Grand Safari Bédouin (envoyer à valider)"
            }
            onCancel={() => setPendingRedirect(null)}
            onProceedAnyway={async () => {
              const { item } = pendingRedirect;
              setPendingRedirect(null);
              await onBusEscalation(item.nom, null);
              setPendingBusStatus({ nomActivite: item.nom, statut: "en_attente", message: "" });
            }}
          />
        )}
        {pendingCaireAeroport && (
          <CaireAeroportAlert
            onCancel={() => setPendingCaireAeroport(null)}
            onProceedAnyway={() => {
              const item = pendingCaireAeroport;
              setPendingCaireAeroport(null);
              proceedAfterCaireCheck(item);
            }}
          />
        )}
        {pendingPlongeeGuide && (
          <PlongeeGuideAlert
            onContinue={() => {
              const item = pendingPlongeeGuide;
              setPendingPlongeeGuide(null);
              proceedAfterCaireCheck(item);
            }}
          />
        )}
        {pendingSensTransfert && (
          <TransfertSensModal
            nomActivite={pendingSensTransfert.nom}
            options={transfertSensOptions(pendingSensTransfert.nom)}
            onCancel={() => setPendingSensTransfert(null)}
            onChoose={(option: SensTransfertOption) => {
              const item = pendingSensTransfert;
              setPendingSensTransfert(null);
              startFromCatalogue(item, option.titre);
            }}
          />
        )}
        {pendingTitreLibre && (
          <TitreLibreModal
            exemple="Transfert marina aller / retour"
            onCancel={() => setPendingTitreLibre(null)}
            onConfirm={(titre) => {
              const item = pendingTitreLibre;
              setPendingTitreLibre(null);
              startFromCatalogue(item, titre);
            }}
          />
        )}
        {catalogue.length > 0 && (
          <div className="mb-3 space-y-2">
            <div className="flex gap-2">
              <input
                value={catalogueSearch}
                onChange={(e) => {
                  setCatalogueSearch(e.target.value);
                  if (e.target.value.trim()) setCatalogueToutVoir(false);
                }}
                placeholder="Chercher une activité…"
                className="input flex-1"
              />
              <button
                type="button"
                onClick={() => {
                  setCatalogueToutVoir((v) => !v);
                  setCatalogueSearch("");
                }}
                className={`flex-shrink-0 whitespace-nowrap rounded-md border px-3 py-2 text-sm font-medium ${
                  catalogueToutVoir
                    ? "border-[#171717] bg-[#171717] text-white"
                    : "border-neutral-200 text-[#171717] hover:border-[#171717]"
                }`}
              >
                Tout voir
              </button>
            </div>

            {rechercheNette && (
              <div className="space-y-2">
                {catalogueFiltre.length === 0 ? (
                  <p className="text-sm text-neutral-400">Aucune activité ne correspond.</p>
                ) : (
                  catalogueFiltre.map(activiteBouton)
                )}
              </div>
            )}

            {catalogueToutVoir && (
              <div className="space-y-4">
                {groupesCatalogue.map(({ rubrique, direct, sous }) => (
                  <div key={rubrique}>
                    <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-400">
                      {rubrique}
                    </h3>
                    {direct.length > 0 && <div className="space-y-2">{direct.map(activiteBouton)}</div>}
                    {sous.map(([nom, items]) => (
                      <div key={nom} className="mt-2 pl-3">
                        <h4 className="mb-1 text-[11px] font-medium text-neutral-400">{nom}</h4>
                        <div className="space-y-2">{items.map(activiteBouton)}</div>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        <div className="space-y-2">
          <input
            placeholder="Ou activité personnalisée…"
            value={customName}
            onChange={(e) => setCustomName(e.target.value)}
            className="input"
          />
          <select
            value={customLinkId}
            onChange={(e) => setCustomLinkId(e.target.value)}
            className="input"
          >
            <option value="">Rattachée à quelle activité du catalogue ? *</option>
            {catalogue.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nom}
              </option>
            ))}
          </select>
          <p className="text-xs text-neutral-400">
            Nécessaire pour que cette activité compte dans les statistiques de l&apos;activité du
            catalogue correspondante.
          </p>
          <button
            type="button"
            disabled={creating || !customName.trim() || !customLinkId}
            onClick={startCustom}
            className="w-full rounded-md bg-[#171717] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
          >
            Créer
          </button>
        </div>
        <button type="button" onClick={onCancel} className="mt-3 text-xs text-neutral-400 hover:underline">
          Annuler
        </button>
      </>
    );
  }

  if (!r) return null;

  if (step === "specifs") {
    const missing: string[] = [];
    // Comme pour le vol du client, la pointure peut se remplir plus tard (le
    // client ne l'a pas toujours donnée dès la réservation) — on ne bloque
    // pas "Suivant" ici, seulement "Valider" plus tard sur la fiche (voir
    // ReservationCard).
    if (champsRequis.includes("Créneau (matin / après-midi / coucher de soleil)") && !r.creneau) {
      missing.push("Créneau");
    }
    if (
      champsRequis.includes("Conducteurs & passagers") &&
      (r.nb_conducteurs == null || r.nb_passagers == null)
    ) {
      missing.push("Conducteurs & passagers");
    }
    if (
      champsRequis.includes(CHAMP_SITE_VISITE_CAIRE) &&
      !r.site_caire
    ) {
      missing.push("Site visité");
    }
    // Un transfert aéroport sans numéro de vol ni horaire ne peut pas être
    // organisé côté équipe Égypte — impossible de continuer la résa tant
    // que les deux ne sont pas remplis (demande explicite de Mélanie,
    // contrairement à la pointure/site visité qui restent différables).
    if (champsRequis.includes("Vol & horaire") && (!r.numero_vol.trim() || !r.horaire_vol.trim())) {
      missing.push("Vol & horaire");
    }
    champsRequisPersonnalises.forEach((c) => {
      if (!(r.champs_requis_coches || []).includes(c)) missing.push(c);
    });

    // "specifs" peut disparaître de `steps` en cours de route (ex. bascule
    // Le Caire en mini-bus → VIP, dont le catalogue n'a plus aucun champ
    // requis) alors qu'on est encore dessus — steps.indexOf("specifs")
    // renvoie alors -1, et steps[0] ("choix") était pris à tort comme
    // étape suivante. Repli sur l'étape qui suivrait logiquement dans ce
    // cas : "date" (specifs la précédait) ou juste après "date" (specifs
    // la suivait, cas "Vol & horaire").
    const specifsIdx = steps.indexOf("specifs");
    const specifsNextStep =
      specifsIdx >= 0
        ? steps[specifsIdx + 1]
        : specifsApresDate
          ? steps[steps.indexOf("date") + 1]
          : "date";
    const goNext = () => {
      if (missing.length > 0) {
        setValidationError(true);
        return;
      }
      setValidationError(false);
      setStep(specifsNextStep);
    };

    return wrap(
      <>
        <div className="grid grid-cols-2 gap-3">
          {champsRequis.includes("Pointure") && (
            <>
              <Field label="Pointure des clients (palmes)">
                {(() => {
                  const { nbAd: nbAdPointure, nbEnf: nbEnfPointure } = participantsFor(r, client);
                  const nbPersonnes = Math.max(nbAdPointure + nbEnfPointure, 1);
                  const pointures = r.pointure ? r.pointure.split("+") : [];
                  while (pointures.length < nbPersonnes) pointures.push("");
                  return (
                    <div className="flex flex-wrap gap-1.5">
                      {pointures.slice(0, nbPersonnes).map((p, i) => (
                        <input
                          key={i}
                          type="number"
                          inputMode="numeric"
                          value={p}
                          onChange={(e) => {
                            const next = [...pointures];
                            next[i] = e.target.value.replace(/[^0-9]/g, "");
                            onUpdateReservation(r.id, { pointure: next.slice(0, nbPersonnes).join("+") });
                          }}
                          className="input w-16"
                        />
                      ))}
                    </div>
                  );
                })()}
              </Field>
              <p className="col-span-2 text-xs text-neutral-400">
                Tu peux passer cette étape si le client ne t&apos;a pas encore donné les pointures —
                l&apos;activité restera en attente tant qu&apos;elles ne sont pas remplies, avec un
                rappel au moment de la valider.
              </p>
            </>
          )}
          {champsRequis.includes("Créneau (matin / après-midi / coucher de soleil)") && (
            <Field label="Créneau *">
              <select
                value={r.creneau}
                onChange={(e) => {
                  const creneau = e.target.value;
                  // Certaines activités (Safari quad, Buggy...) ont une
                  // formule "coucher de soleil" à part entière dans le
                  // catalogue, avec son propre prix — voir
                  // CRENEAU_COUCHER_DE_SOLEIL_SWITCH dans resa.ts. Ce n'est
                  // jamais un simple changement de libellé : il faut aussi
                  // rebasculer le prix et le lien catalogue, comme pour
                  // "Le Caire mini-bus" → VIP un peu plus bas dans ce
                  // fichier (sinon la carte reste facturée au tarif normal
                  // malgré le nouveau titre).
                  const nomCible =
                    catalogueItem && !isCustomFlow && creneau === "Coucher de soleil"
                      ? creneauCoucherDeSoleilCible(catalogueItem.nom)
                      : null;
                  const itemSunset = nomCible ? catalogue.find((a) => a.nom === nomCible) : null;
                  if (itemSunset) {
                    onUpdateReservation(r.id, {
                      creneau,
                      nom_activite: itemSunset.nom,
                      catalogue_item_id: itemSunset.id,
                      pu_adulte: itemSunset.pu_adulte,
                      pu_enfant: itemSunset.pu_enfant,
                      pu_bebe: itemSunset.pu_bebe,
                      pu_accompagnateur: itemSunset.pu_accompagnateur,
                      pu_enfant_3ans: itemSunset.pu_enfant_3ans,
                      pu_enfant_3ans_age: itemSunset.pu_enfant_3ans_age,
                      tarif_mode: itemSunset.tarif_mode,
                      prix_groupe_base: itemSunset.prix_groupe_base,
                      prix_groupe_extra1: itemSunset.prix_groupe_extra1,
                      prix_groupe_extra_enfant: itemSunset.prix_groupe_extra_enfant,
                      horaire_approx: itemSunset.horaire_approx,
                      inclus: (itemSunset.inclus_liste || []).join(", ") || itemSunset.inclus,
                      non_inclus: itemSunset.non_inclus,
                      a_prevoir: itemSunset.a_prevoir,
                      point_rdv: itemSunset.point_rdv,
                      photo_path: itemSunset.photo_path,
                    });
                    return;
                  }
                  onUpdateReservation(r.id, {
                    creneau,
                    ...(catalogueItem && !isCustomFlow && estBaseAvecFormuleCoucherDeSoleil(catalogueItem.nom)
                      ? { nom_activite: catalogueItem.nom }
                      : catalogueItem && !isCustomFlow
                        ? {
                            nom_activite: titleWithSuffix(
                              baseTitleFor(catalogueItem, r.ile_selectionnee, r.ile_selectionnee_2),
                              creneau
                            ),
                          }
                        : {}),
                  });
                }}
                className={`input ${
                  validationError && !r.creneau ? "border-red-300 focus:border-red-400" : ""
                }`}
              >
                <option value="">—</option>
                {creneauxDisponiblesPour(catalogueItem?.nom || "").map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </Field>
          )}
          {champsRequis.includes("Conducteurs & passagers") && (
            <>
              <Field label="Conducteurs *">
                <input
                  type="number"
                  min={0}
                  value={r.nb_conducteurs ?? ""}
                  onChange={(e) =>
                    onUpdateReservation(r.id, {
                      nb_conducteurs: e.target.value === "" ? null : Number(e.target.value),
                    })
                  }
                  className={`input ${
                    validationError && r.nb_conducteurs == null
                      ? "border-red-300 focus:border-red-400"
                      : ""
                  }`}
                />
              </Field>
              <Field label="Passagers *">
                <input
                  type="number"
                  min={0}
                  value={r.nb_passagers ?? ""}
                  onChange={(e) =>
                    onUpdateReservation(r.id, {
                      nb_passagers: e.target.value === "" ? null : Number(e.target.value),
                    })
                  }
                  className={`input ${
                    validationError && r.nb_passagers == null
                      ? "border-red-300 focus:border-red-400"
                      : ""
                  }`}
                />
              </Field>
            </>
          )}
          {champsRequis.includes("Vol & horaire") && (
            <>
              <Field label="Numéro de vol du client *">
                <input
                  value={r.numero_vol}
                  onChange={(e) => onUpdateReservation(r.id, { numero_vol: e.target.value })}
                  className={`input ${
                    validationError && !r.numero_vol.trim() ? "border-red-300 focus:border-red-400" : ""
                  }`}
                />
              </Field>
              <Field
                label={
                  (senseTransfertAeroport(r.nom_activite) === "hotel_aeroport"
                    ? "Horaire de départ"
                    : "Horaire d'arrivée") + " *"
                }
              >
                <input
                  value={r.horaire_vol}
                  onChange={(e) => onUpdateReservation(r.id, { horaire_vol: e.target.value })}
                  className={`input ${
                    validationError && !r.horaire_vol.trim() ? "border-red-300 focus:border-red-400" : ""
                  }`}
                />
              </Field>
              <div className="col-span-2">
                <PhotoVolUpload
                  path={r.photo_vol_path}
                  onChange={(path) => onUpdateReservation(r.id, { photo_vol_path: path })}
                />
              </div>
              <p className="col-span-2 text-xs text-neutral-400">
                Obligatoires pour organiser le transfert côté équipe Égypte — impossible de
                continuer sans ces deux informations.
              </p>
            </>
          )}
          {champsRequis.includes(CHAMP_SITE_VISITE_CAIRE) && (
            <Field label="Site visité *">
              <select
                value={r.site_caire}
                onChange={(e) => onUpdateReservation(r.id, { site_caire: e.target.value })}
                className={`input ${
                  validationError && !r.site_caire ? "border-red-300 focus:border-red-400" : ""
                }`}
              >
                <option value="">—</option>
                {SITES_CAIRE.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </Field>
          )}
        </div>
        {isGrandEgyptianMuseum(r.site_caire) && (
          <p className="mt-3 text-xs font-medium text-[#0F5C56]">
            ℹ️ Supplément Grand Egyptian Museum appliqué automatiquement : +20 € par adulte, +10 €
            par enfant (gratuit ≤ 3 ans).
          </p>
        )}
        {champsRequisPersonnalises.length > 0 && (
          <div className="mt-3 space-y-2">
            {champsRequisPersonnalises.map((c) => {
              const checked = (r.champs_requis_coches || []).includes(c);
              // Cas spécial "Le Caire en mini-bus" : au lieu d'une simple case
              // à cocher, on pousse activement l'upgrade vers la formule VIP
              // (avec Grand Egyptian Museum) — un bouton bascule directement
              // l'activité sur le catalogue VIP plutôt que de se contenter de
              // cocher "proposé".
              if (c === CAIRE_MINIBUS_VIP_CHAMP && isCaireMiniBusBase(catalogueItem?.nom)) {
                const itemVip = catalogue.find((a) => isCaireMiniBusVip(a.nom));
                return (
                  <div key={c} className="rounded-md border-2 border-red-600 bg-red-50 p-3">
                    <p className="text-sm font-semibold text-red-700">
                      ⚠ Pensez au nouveau musée (Grand Egyptian Museum) — indique au client de passer en
                      formule VIP.
                    </p>
                    <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                      {itemVip && (
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateReservation(r.id, {
                              nom_activite: itemVip.nom,
                              catalogue_item_id: itemVip.id,
                              pu_adulte: itemVip.pu_adulte,
                              pu_enfant: itemVip.pu_enfant,
                              pu_bebe: itemVip.pu_bebe,
                              pu_accompagnateur: itemVip.pu_accompagnateur,
                              pu_enfant_3ans: itemVip.pu_enfant_3ans,
                              pu_enfant_3ans_age: itemVip.pu_enfant_3ans_age,
                              tarif_mode: itemVip.tarif_mode,
                              prix_groupe_base: itemVip.prix_groupe_base,
                              prix_groupe_extra1: itemVip.prix_groupe_extra1,
                              prix_groupe_extra_enfant: itemVip.prix_groupe_extra_enfant,
                              horaire_approx: itemVip.horaire_approx,
                              inclus: (itemVip.inclus_liste || []).join(", ") || itemVip.inclus,
                              non_inclus: itemVip.non_inclus,
                              a_prevoir: itemVip.a_prevoir,
                              point_rdv: itemVip.point_rdv,
                              photo_path: itemVip.photo_path,
                            })
                          }
                          className="flex-1 rounded-md bg-red-600 px-3 py-2 text-sm font-semibold text-white hover:opacity-90"
                        >
                          Basculer en formule VIP ({itemVip.pu_adulte} € / pers.)
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateReservation(r.id, {
                            champs_requis_coches: [...(r.champs_requis_coches || []), c],
                          })
                        }
                        className="flex-1 rounded-md border border-red-600 px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-100"
                      >
                        Proposé — le client garde la formule classique
                      </button>
                    </div>
                  </div>
                );
              }
              return (
                <label
                  key={c}
                  className={`flex items-center gap-2 text-sm text-neutral-700 ${
                    validationError && !checked ? "text-red-600" : ""
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) =>
                      onUpdateReservation(r.id, {
                        champs_requis_coches: e.target.checked
                          ? [...(r.champs_requis_coches || []), c]
                          : (r.champs_requis_coches || []).filter((x) => x !== c),
                      })
                    }
                  />
                  {c} *
                </label>
              );
            })}
          </div>
        )}

        {validationError && missing.length > 0 && (
          <div className="mt-3 rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">
            ⚠ Impossible de continuer — champs manquants : {missing.join(", ")}
          </div>
        )}

        {navButtons(
          goNext,
          specifsNextStep === "date"
            ? "Suivant — Date"
            : specifsNextStep === "ile"
              ? "Suivant — Île"
              : specifsNextStep === "moment"
                ? "Suivant — Matin/après-midi"
                : "Suivant — Participants"
        )}
      </>
    );
  }

  if (step === "date") {
    const isSpa = isSpaMassage(r.nom_activite);
    const billetInterneGenerique = needsBilletInterneGenerique(catalogueItem?.nom || r.nom_activite);
    const isBilletAvionGenerique = isBilletsAvionGenerique(catalogueItem?.nom || r.nom_activite);
    const dureeJours = dureeJoursActivite(catalogueItem?.nom || r.nom_activite);
    const missingDate = !r.date_debut;
    const missingHoraire = isSpa && !r.horaire_souhaite;
    const missingVilles =
      isBilletAvionGenerique && (!r.billet_ville_depart.trim() || !r.billet_ville_arrivee.trim());
    const joursDisponibles = catalogueItem?.jours_disponibles || [];
    const jourMismatch = joursDisponiblesMismatch(r.date_debut, joursDisponibles);
    const nextStep = steps[steps.indexOf("date") + 1];
    const nextLabel =
      nextStep === "ile"
        ? "Suivant — Île"
        : nextStep === "moment"
          ? "Suivant — Matin/après-midi"
          : nextStep === "specifs"
            ? "Suivant — Informations requises"
            : "Suivant — Participants";

    // Ce qui se passe une fois la date acceptée (jour valide, ou jour
    // refusé mais l'employée a demandé/obtenu l'autorisation) — factorisé
    // pour être identique que ça vienne du bouton "Suivant" normal ou de la
    // demande d'autorisation résolue immédiatement.
    const proceedAfterDate = () => {
      // Jamais en édition d'une activité déjà en place (billet déjà traité
      // depuis longtemps, parfois des jours plus tôt) — sinon rouvrir "Le
      // Caire en avion" juste pour ajouter une option/info repose "Avez-vous
      // prévenu Hossam ?" à chaque fois, ce qui donnait l'impression que le
      // formulaire refusait d'avancer (vécu sur Nathan DENIS). Même garde
      // que acompteMinAsked/completeFinish un peu plus bas pour ce même cas.
      if (!editReservationId && isLeCaireEnAvion(catalogueItem?.nom || r.nom_activite) && !hossamAskedPremiere) {
        setHossamPopup("premiere");
        return;
      }
      setStep(nextStep);
    };

    const goNext = () => {
      if (missingDate || missingHoraire || missingVilles) {
        setValidationError(true);
        return;
      }
      setValidationError(false);
      if (jourMismatch && jourAcceptedDate !== r.date_debut) {
        setJourAlertOpen(true);
        return;
      }
      proceedAfterDate();
    };

    return wrap(
      <>
        <Field label="Date début">
          <input
            type="date"
            value={r.date_debut ?? ""}
            onChange={(e) => {
              const newDate = e.target.value || null;
              if (!anneeDatePlausible(newDate)) return;
              // Pré-remplissage utile à la création (le tarif catalogue par
              // défaut n'a encore jamais été retouché) — mais en édition
              // d'une réservation existante, un changement de date (ex.
              // report client) ne doit jamais écraser en silence un prix déjà
              // négocié/confirmé pour ce client. L'employée reste alertée du
              // tarif haute saison attendu via le blocage de l'étape Tarifs
              // (hauteSaisonMismatch plus bas) si besoin.
              const attendu =
                catalogueItem && !editReservationId ? hauteSaisonAttendu(newDate, catalogueItem) : null;
              // Symétrique : si la nouvelle date sort de la haute saison, on
              // revient au tarif normal du catalogue plutôt que de laisser le
              // prix haute saison collé à la réservation (bug initial :
              // hauteSaisonAttendu renvoie null en dehors de la période, donc
              // rien ne réappliquait jamais le tarif normal).
              const tarifSync =
                catalogueItem && !editReservationId
                  ? attendu || { pu_adulte: catalogueItem.pu_adulte, pu_enfant: catalogueItem.pu_enfant }
                  : null;
              onUpdateReservation(r.id, {
                date_debut: newDate,
                ...(tarifSync ? { pu_adulte: tarifSync.pu_adulte, pu_enfant: tarifSync.pu_enfant } : {}),
                // Le Caire en avion synchronise sa date de billet via le
                // popup Hossam à la création, mais ce popup ne se redéclenche
                // jamais sur une activité déjà en place (voir proceedAfterDate
                // plus haut) — sans la synchro ici aussi, corriger la date
                // d'une activité "Le Caire en avion" existante laissait
                // billet_date périmé, et donc le tableau Suivis > Billets
                // d'avion affichait l'ancienne date alors que la fiche client
                // montrait la bonne (vécu, demande de Mélanie, 2026-11-14).
                ...(billetInterneGenerique || isLeCaireEnAvion(catalogueItem?.nom || r.nom_activite)
                  ? { billet_date: newDate }
                  : {}),
                // Activités sur plusieurs jours (Le Caire/Louxor 2 jours,
                // Montgolfière, Siwa...) — la date de fin se présélectionne
                // automatiquement, mais reste modifiable ensuite. On l'écrit
                // toujours (explicitement null si l'activité n'est pas
                // multi-jours) pour effacer une éventuelle date de fin
                // restée d'une activité multi-jours précédemment liée. Une
                // activité sur mesure n'a aucune durée détectable depuis son
                // nom (texte libre) — sa date de fin, si elle en a une, est
                // toujours saisie à la main : ne jamais l'effacer ici.
                date_fin: dureeJours && newDate ? addDays(newDate, dureeJours - 1) : isCustomFlow ? r.date_fin : null,
              });
            }}
            className={`input max-w-[220px] ${
              validationError && missingDate ? "border-red-300 focus:border-red-400" : ""
            }`}
          />
        </Field>

        {(dureeJours || isCustomFlow) && (
          <Field label={isCustomFlow ? "Date fin (si l'activité dure plusieurs jours)" : "Date fin"}>
            <input
              type="date"
              value={r.date_fin ?? ""}
              onChange={(e) => {
                const newDate = e.target.value || null;
                if (!anneeDatePlausible(newDate)) return;
                onUpdateReservation(r.id, { date_fin: newDate });
              }}
              className="input max-w-[220px]"
            />
          </Field>
        )}

        {validationError && missingDate && (
          <div className="mt-3 rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">
            ⚠ Impossible de continuer — la date de l&apos;activité est obligatoire.
          </div>
        )}

        {isBilletAvionGenerique && (
          <div className="mt-3 grid grid-cols-2 gap-3">
            {(
              [
                ["Ville de départ", "billet_ville_depart"],
                ["Ville d'arrivée", "billet_ville_arrivee"],
              ] as const
            ).map(([label, field]) => {
              const value = r[field];
              const isAutre = !!value && !(VILLES_BILLET_AVION as readonly string[]).slice(0, 4).includes(value);
              const selectValue = isAutre ? "Autre" : value;
              return (
                <Field key={field} label={`${label} *`}>
                  <select
                    value={selectValue}
                    onChange={(e) => {
                      const v = e.target.value;
                      const nextValue = v === "Autre" ? "" : v;
                      const depart = field === "billet_ville_depart" ? nextValue : r.billet_ville_depart;
                      const arrivee = field === "billet_ville_arrivee" ? nextValue : r.billet_ville_arrivee;
                      onUpdateReservation(r.id, {
                        [field]: nextValue,
                        nom_activite: billetAvionTitle(catalogueItem?.nom || "Billets d'avion", depart, arrivee),
                      });
                    }}
                    className={`input ${
                      validationError && !value.trim() ? "border-red-300 focus:border-red-400" : ""
                    }`}
                  >
                    <option value="">—</option>
                    {VILLES_BILLET_AVION.map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                  {isAutre && (
                    <input
                      value={value}
                      onChange={(e) => {
                        const nextValue = e.target.value;
                        const depart = field === "billet_ville_depart" ? nextValue : r.billet_ville_depart;
                        const arrivee = field === "billet_ville_arrivee" ? nextValue : r.billet_ville_arrivee;
                        onUpdateReservation(r.id, {
                          [field]: nextValue,
                          nom_activite: billetAvionTitle(catalogueItem?.nom || "Billets d'avion", depart, arrivee),
                        });
                      }}
                      placeholder="Préciser la ville"
                      className="input mt-1.5"
                    />
                  )}
                </Field>
              );
            })}
          </div>
        )}

        {validationError && missingVilles && (
          <div className="mt-3 rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">
            ⚠ Impossible de continuer — la ville de départ et la ville d&apos;arrivée sont
            obligatoires.
          </div>
        )}

        {jourAlertOpen && r.date_debut && (
          <JourIndisponibleAlert
            nomActivite={catalogueItem?.nom || r.nom_activite}
            jourChoisi={weekdayFr(r.date_debut)}
            joursDisponibles={joursDisponibles}
            onChangeDate={() => setJourAlertOpen(false)}
            onDemanderAutorisation={async () => {
              await onJourEscalation(
                catalogueItem?.nom || r.nom_activite,
                r.id,
                r.date_debut as string,
                weekdayFr(r.date_debut as string),
                joursDisponibles
              );
              setJourAcceptedDate(r.date_debut);
              setJourAlertOpen(false);
              proceedAfterDate();
            }}
            onPasserPrivatif={async () => {
              const { nbAd, nbEnf } = participantsFor(r, client);
              onAddOption(r.id, {
                nom: "Privatif",
                prix: 5,
                quantite: nbAd + nbEnf,
                verrouille: true,
              });
              setJourAcceptedDate(r.date_debut);
              setJourAlertOpen(false);
              proceedAfterDate();
            }}
          />
        )}

        {hossamPopup === "premiere" && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
            <div className="w-full max-w-sm rounded-[6px] border border-[#eaeaea] bg-white p-6">
              <h2 className="font-heading mb-2 text-lg font-semibold text-[#171717]">
                ✈ Billet d&apos;avion — Le Caire
              </h2>
              <p className="mb-4 text-sm text-neutral-600">
                Avez-vous prévenu Hossam ? Cette date est-elle bien disponible pour le billet
                d&apos;avion ?
              </p>
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onUpdateReservation(r.id, {
                      billet_requis: true,
                      billet_ville_depart: "Hurghada",
                      billet_ville_arrivee: "Le Caire",
                      billet_date: r.date_debut,
                      billet_etape: "attente_hossam",
                      billet_demande_envoyee_le: todayStr(),
                    });
                    setHossamAskedPremiere(true);
                    setHossamPopup(null);
                    setStep(nextStep);
                  }}
                  className="rounded-md bg-[#171717] px-3 py-2 text-left text-sm font-medium text-white hover:opacity-90"
                >
                  Oui, j&apos;ai prévenu Hossam — on attend l&apos;acompte du client pour valider
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onUpdateReservation(r.id, {
                      billet_requis: true,
                      billet_ville_depart: "Hurghada",
                      billet_ville_arrivee: "Le Caire",
                      billet_date: r.date_debut,
                    });
                    setHossamAskedPremiere(true);
                    setHossamPopup(null);
                    setStep(nextStep);
                  }}
                  className="rounded-md border border-neutral-300 px-3 py-2 text-left text-sm text-neutral-600 hover:bg-neutral-50"
                >
                  Je n&apos;ai pas encore prévenu Hossam
                </button>
              </div>
            </div>
          </div>
        )}
        {isSpa && (
          <div className="mt-3">
            <Field label="Horaire souhaité *">
              {(() => {
                // Deux menus séparés (heure bornée 10-19, minute libre) plutôt
                // qu'un <input type="time"> : le sélecteur natif du
                // navigateur n'empêche pas réellement de choisir en dehors de
                // min/max (ça ne fait qu'invalider le champ silencieusement),
                // ce qui laissait passer n'importe quelle heure.
                const [hActuelle, mActuelle] = r.horaire_souhaite ? r.horaire_souhaite.split(":") : ["", ""];
                const setHoraire = (h: string, m: string) => {
                  if (!h || !m) {
                    onUpdateReservation(r.id, { horaire_souhaite: "" });
                    return;
                  }
                  onUpdateReservation(r.id, { horaire_souhaite: `${h}:${m}` });
                };
                return (
                  <div className="flex gap-2">
                    <select
                      value={hActuelle}
                      onChange={(e) => setHoraire(e.target.value, mActuelle || "00")}
                      className={`input ${missingHoraire && validationError ? "border-red-300 focus:border-red-400" : ""}`}
                    >
                      <option value="">Heure</option>
                      {SPA_HEURES.map((h) => (
                        <option key={h} value={h}>
                          {h}h
                        </option>
                      ))}
                    </select>
                    <select
                      value={mActuelle}
                      onChange={(e) => setHoraire(hActuelle || "10", e.target.value)}
                      className={`input ${missingHoraire && validationError ? "border-red-300 focus:border-red-400" : ""}`}
                    >
                      <option value="">Minutes</option>
                      {SPA_MINUTES.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                );
              })()}
            </Field>
            <p className="mt-1 text-xs text-neutral-400">
              Spa ouvert de 10h à 21h — dernier créneau possible à 19h.
            </p>
          </div>
        )}

        {validationError && missingHoraire && (
          <div className="mt-3 rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">
            ⚠ Impossible de continuer — l&apos;horaire souhaité est obligatoire.
          </div>
        )}

        {navButtons(goNext, nextLabel)}
      </>
    );
  }

  if (step === "ile") {
    const iType = speedboatIleType(catalogueItem?.nom || r.nom_activite);
    const missingIle = !r.ile_selectionnee;
    const nextStep = steps[steps.indexOf("ile") + 1];
    const nextLabel = nextStep === "moment" ? "Suivant — Matin/après-midi" : "Suivant — Participants";

    const selectIle = (ile: string) => {
      onUpdateReservation(r.id, {
        ile_selectionnee: ile,
        nom_activite: speedboatIleTitre(iType || "complete", ile, r.ile_selectionnee_2 || undefined),
      });
      setValidationError(false);
    };

    const goNext = () => {
      if (missingIle) {
        setValidationError(true);
        return;
      }
      setStep(nextStep);
    };

    return wrap(
      <>
        <div className="grid grid-cols-2 gap-2">
          {SPEEDBOAT_ILES.map((ile) => (
            <button
              key={ile}
              type="button"
              onClick={() => selectIle(ile)}
              className={`rounded-md border px-3 py-2 text-sm font-medium ${
                r.ile_selectionnee === ile
                  ? "border-[#171717] bg-[#171717] text-white"
                  : "border-neutral-200 text-neutral-700 hover:border-[#171717]"
              }`}
            >
              {ile}
            </button>
          ))}
        </div>
        {r.ile_selectionnee === "Oziréa" && ozireaRepasInclus(r.nom_activite) && (
          <p className="mt-3 text-xs font-medium text-[#0F5C56]">
            ℹ️ Supplément Oziréa appliqué automatiquement : +30 € par adulte, +15 € par enfant.
          </p>
        )}
        {validationError && missingIle && (
          <div className="mt-3 rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">
            ⚠ Impossible de continuer — merci de sélectionner une île.
          </div>
        )}

        {navButtons(goNext, nextLabel)}
      </>
    );
  }

  if (step === "moment") {
    // "Journée" est la valeur neutre posée à la création (voir
    // startFromCatalogue/startCustom) — sur cette étape elle vaut "pas
    // encore choisi", jamais une vraie option (les boutons ne proposent que
    // Matin/Après-midi).
    const missingMoment = !r.moment || r.moment === "Journée";
    const nextStep = steps[steps.indexOf("moment") + 1];
    const isMaisonDauphins = isSpeedboatPriveMaisonDauphins(catalogueItem?.nom || r.nom_activite);

    const goNext = () => {
      if (missingMoment) {
        setValidationError(true);
        return;
      }
      setValidationError(false);
      setStep(nextStep);
    };

    return wrap(
      <>
        {isMaisonDauphins && (
          <div className="mb-3 flex items-start gap-2 rounded-md bg-orange-50 px-3 py-2 text-xs text-orange-700">
            <span>⚠</span>
            <span>{MAISON_DAUPHINS_TEXT}</span>
          </div>
        )}
        <Field label="Créneau *">
          <select
            value={missingMoment ? "" : r.moment}
            onChange={(e) => {
              const m = e.target.value;
              onUpdateReservation(r.id, {
                moment: m,
                ...(catalogueItem && !isCustomFlow
                  ? { nom_activite: titleWithSuffix(baseTitleFor(catalogueItem, r.ile_selectionnee, r.ile_selectionnee_2), m) }
                  : {}),
              });
              setValidationError(false);
            }}
            className={`input ${validationError && missingMoment ? "border-red-300 focus:border-red-400" : ""}`}
          >
            <option value="">—</option>
            {MOMENTS_SPEEDBOAT.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </Field>
        {validationError && missingMoment && (
          <div className="mt-3 rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">
            ⚠ Impossible de continuer — merci de sélectionner matin ou après-midi.
          </div>
        )}

        {navButtons(goNext, "Suivant — Participants")}
      </>
    );
  }

  if (step === "participants") {
    return wrap(
      <>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onUpdateReservation(r.id, { participants_mode: "tous" })}
            className={`rounded-full border px-3 py-1 text-xs ${
              r.participants_mode !== "custom"
                ? "border-[#171717] bg-[#171717] text-white"
                : "border-neutral-300 text-neutral-600"
            }`}
          >
            Tous ({client.adultes} ad.
            {client.enfants > 0 ? ` + ${client.enfants} enf.` : ""}
            {client.bebes > 0 ? ` + ${client.bebes} béb.` : ""})
          </button>
          <button
            type="button"
            onClick={() => onUpdateReservation(r.id, { participants_mode: "custom" })}
            className={`rounded-full border px-3 py-1 text-xs ${
              r.participants_mode === "custom"
                ? "border-[#C9973E] bg-[#C9973E] text-white"
                : "border-neutral-300 text-neutral-600"
            }`}
          >
            Personnaliser
          </button>
        </div>
        {r.participants_mode === "custom" && (
          <div className="mt-3 grid grid-cols-3 gap-3">
            <Field label="Adultes participants">
              <input
                type="number"
                value={r.participants_adultes}
                onChange={(e) =>
                  onUpdateReservation(r.id, { participants_adultes: Number(e.target.value) })
                }
                className="input"
              />
            </Field>
            <Field label="Enfants participants">
              <input
                type="number"
                value={r.participants_enfants}
                onChange={(e) =>
                  onUpdateReservation(r.id, { participants_enfants: Number(e.target.value) })
                }
                className="input"
              />
            </Field>
            <Field label="Bébés participants">
              <input
                type="number"
                value={r.participants_bebes}
                onChange={(e) =>
                  onUpdateReservation(r.id, { participants_bebes: Number(e.target.value) })
                }
                className="input"
              />
            </Field>
            <Field label="Accompagnateurs">
              <input
                type="number"
                value={r.participants_accompagnateurs}
                onChange={(e) =>
                  onUpdateReservation(r.id, { participants_accompagnateurs: Number(e.target.value) })
                }
                className="input"
              />
            </Field>
            <Field
              label={
                isMontgolfiereActivity(catalogueItem?.nom || r.nom_activite)
                  ? "Enfants 4-7 ans (visites)"
                  : "Enfants 2-3 ans"
              }
            >
              <input
                type="number"
                value={r.participants_enfants_3ans}
                onChange={(e) =>
                  onUpdateReservation(r.id, { participants_enfants_3ans: Number(e.target.value) })
                }
                className="input"
              />
            </Field>
            <Field label="Noms">
              <input
                value={r.participants_noms}
                onChange={(e) => onUpdateReservation(r.id, { participants_noms: e.target.value })}
                className="input"
              />
            </Field>
          </div>
        )}
        <div className="mt-3">
          {showPaxHint && (
            <p className="mb-2 text-xs font-semibold text-red-600">
              ⚠ Conseillé : écrivez vous-même le texte affiché ci-dessous. Exemple : «{" "}
              {showQuadPaxHint ? "2 conducteurs, 3 passagers" : "3 participants à cheval, 2 passagers"} »
            </p>
          )}
          <label
            className={`flex items-center gap-2 text-xs ${
              showPaxHint ? "font-semibold text-red-600" : "text-neutral-500"
            }`}
          >
            <input
              type="checkbox"
              checked={showPaxOverride}
              onChange={(e) => {
                setShowPaxOverride(e.target.checked);
                if (!e.target.checked) onUpdateReservation(r.id, { pax_override: "" });
              }}
            />
            Écrire moi-même le texte affiché (ex. «{" "}
            {showQuadPaxHint ? "2 conducteurs, 3 passagers" : "2 participants, 1 accompagnateur"} »)
          </label>
          {showPaxOverride && (
            <input
              placeholder="Texte à afficher"
              value={r.pax_override}
              onChange={(e) => onUpdateReservation(r.id, { pax_override: e.target.value })}
              className="input mt-1"
            />
          )}
        </div>

        {navButtons(() => {
          // Certaines activités du catalogue démarrent déjà en forfait
          // groupe (tarif_mode copié depuis le catalogue) — sans ce
          // pré-remplissage ici, le clic sur "Forfait groupe" (qui fait le
          // même travail) n'a jamais lieu puisque le mode est déjà actif.
          if (r.tarif_mode === "groupe") {
            const { nbAd, nbEnf, nbBebe } = participantsFor(r, client);
            const { extra1, extraEnfants, extraBebes } = groupeExtraCounts(
              nbAd,
              nbEnf,
              catalogueItem?.prix_groupe_base_pax ?? 0,
              nbBebe
            );
            onUpdateReservation(r.id, {
              participants_extra1: extra1,
              participants_extra_enfants: extraEnfants,
              participants_extra_bebes: extraBebes,
            });
          }
          setStep(steps[steps.indexOf("participants") + 1]);
        }, showMonteStep ? "Suivant — Monte des enfants" : "Suivant — Tarifs")}
      </>
    );
  }

  if (step === "monte") {
    const { nbAd, nbEnf } = participantsFor(r, client);
    const reponses = Array.from({ length: nbEnf }, (_, i) => (r.enfants_monte || [])[i] || "seul");
    const nextStep = steps[steps.indexOf("monte") + 1];

    const setReponse = (i: number, valeur: "derriere" | "seul") => {
      const next = [...reponses];
      next[i] = valeur;
      onUpdateReservation(r.id, { enfants_monte: next });
    };

    const goNext = () => {
      const nbDerriere = reponses.filter((x) => x === "derriere").length;
      // Un enfant qui monte seul loue son propre cheval/chameau — il paie
      // donc le tarif adulte (prix par animal), pas le tarif enfant. Un
      // enfant derrière un adulte compte comme accompagnateur mais ne paie
      // rien (le tarif accompagnateur de cette activité doit être à 0 €
      // dans le catalogue).
      const nbSeul = nbEnf - nbDerriere;
      const nbChevaux = nbAd + nbSeul;
      onUpdateReservation(r.id, {
        enfants_monte: reponses,
        participants_mode: "custom",
        participants_adultes: nbChevaux,
        participants_enfants: 0,
        participants_accompagnateurs: nbDerriere,
      });
      setStep(nextStep);
    };

    return wrap(
      <>
        <p className="mb-3 text-sm text-neutral-500">
          Chaque enfant monte-t-il seul (son propre {catalogueItem?.nom.toLowerCase().includes("chameau") ? "chameau" : "cheval"}) ou derrière un adulte (accompagnateur) ?
        </p>
        <p className="mb-3 text-xs text-[#8B4531]">
          💡 Un enfant seul paie le tarif adulte (prix par animal). Un enfant derrière un adulte
          compte comme accompagnateur et ne paie rien.
        </p>
        <div className="space-y-2">
          {Array.from({ length: nbEnf }).map((_, i) => (
            <div key={i} className="flex items-center justify-between gap-2 rounded-md border border-neutral-200 px-3 py-2">
              <span className="text-sm font-medium text-[#171717]">Enfant {i + 1}</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setReponse(i, "seul")}
                  className={`rounded-full border px-3 py-1 text-xs ${
                    reponses[i] === "seul"
                      ? "border-[#171717] bg-[#171717] text-white"
                      : "border-neutral-300 text-neutral-600"
                  }`}
                >
                  Seul
                </button>
                <button
                  type="button"
                  onClick={() => setReponse(i, "derriere")}
                  className={`rounded-full border px-3 py-1 text-xs ${
                    reponses[i] === "derriere"
                      ? "border-[#C9973E] bg-[#C9973E] text-white"
                      : "border-neutral-300 text-neutral-600"
                  }`}
                >
                  Derrière un adulte
                </button>
              </div>
            </div>
          ))}
        </div>

        {navButtons(goNext, "Suivant — Tarifs")}
      </>
    );
  }

  if (step === "tarifs") {
    const { nbAd, nbEnf, nbBebe, nbAcc, nbEnf3 } = participantsFor(r, client);
    const total = resaTotalMontant(r, client, options, tarifs);
    const breakdown = resaBreakdown(r, client, options, tarifs, reservations, hotelVilleEffectif);

    // Modifier le "x N" d'adulte/enfant/bébé en mode "tous" doit basculer en
    // "custom" (sinon rien à modifier — ces nombres sont déduits du séjour
    // du client) tout en gardant les autres nombres déjà déduits, sinon les
    // reste passerait silencieusement à 0.
    const toCustomPatch = (override: Partial<Reservation>): Partial<Reservation> =>
      r.participants_mode === "tous"
        ? {
            participants_mode: "custom",
            participants_adultes: nbAd,
            participants_enfants: nbEnf,
            participants_bebes: nbBebe,
            ...override,
          }
        : override;

    const matchTransfertTarif = (zone: string, vehicule: string) =>
      catTransfertTarifs.find((t) => t.zone === zone && t.vehicule === vehicule);

    // Certaines activités (ex. croisières Nil) ont un tarif dédié pour une
    // période récurrente chaque année (ex. 20 décembre au 7 janvier) — si la
    // date choisie tombe dedans, on bloque tant que le tarif affiché ne
    // correspond pas à ce prix haute saison, pour ne pas facturer le tarif
    // normal par erreur.
    const hauteSaison = catalogueItem ? hauteSaisonAttendu(r.date_debut, catalogueItem) : null;
    const hauteSaisonMismatch =
      !!hauteSaison &&
      r.tarif_mode !== "groupe" &&
      ((nbAd > 0 && Number(r.pu_adulte) !== hauteSaison.pu_adulte) ||
        (nbEnf > 0 && Number(r.pu_enfant) !== hauteSaison.pu_enfant));

    const isMixQuadBuggy =
      r.tarif_mode === "groupe" && isSafariMixQuadBuggy(catalogueItem?.nom || r.nom_activite);
    const mixQuadBuggyMissing =
      isMixQuadBuggy && r.nb_quad == null && r.nb_buggy_normal == null && r.nb_buggy_famille == null;

    const goNextTarifs = () => {
      if (hauteSaisonMismatch || mixQuadBuggyMissing) {
        setValidationError(true);
        return;
      }
      setValidationError(false);
      setStep("options");
    };

    const updateMixQuadBuggy = (patch: Partial<Reservation>) => {
      const nbQuad = patch.nb_quad !== undefined ? patch.nb_quad : r.nb_quad;
      const nbBuggyNormal = patch.nb_buggy_normal !== undefined ? patch.nb_buggy_normal : r.nb_buggy_normal;
      const nbBuggyFamille = patch.nb_buggy_famille !== undefined ? patch.nb_buggy_famille : r.nb_buggy_famille;
      onUpdateReservation(r.id, {
        ...patch,
        prix_groupe_base: prixSafariMixQuadBuggy(nbQuad || 0, nbBuggyNormal || 0, nbBuggyFamille || 0),
      });
    };

    // Sur certaines activités, l'agence organise elle-même le transfert
    // (chameau, cheval, city tour, Aqua Park, spa, Mini Egypt, parachute
    // ascensionnel) : un client seul mobilise quand même un véhicule
    // entier, d'où un supplément (voir supplement_solo_actif, migration
    // 0129) — jusqu'ici cette règle n'existait que dans la formation,
    // jamais rappelée au moment de créer la réservation.
    const soloClient = nbAd + nbEnf + nbBebe === 1 && nbAcc === 0;
    // City tour : 2 participants minimum normalement — réservé
    // exceptionnellement pour 1 seule personne, elle paie le tarif de 2
    // personnes (prix plancher). Le supplément transfert solo ci-dessous
    // ne s'applique plus dans ce cas précis : il est déjà couvert par ce
    // prix plancher, inutile de facturer les deux (demande de Mélanie,
    // 2026-10-18).
    const cityTourPlancher = cityTourPlancherSupplement(r, nbAd, nbEnf, nbBebe, nbAcc, nbEnf3);
    const supplementSoloApplicable =
      !!catalogueItem?.supplement_solo_actif && soloClient && !isCityTour(catalogueItem?.nom || "");

    return wrap(
      <>
        {supplementSoloApplicable && (
          <div className="mb-3 rounded-md border border-[#C9973E]/40 bg-[#C9973E]/10 p-3">
            <p className="text-xs text-[#8B4531]">
              ⚠️ Client seul sur cette activité — l&apos;agence organise elle-même le transfert, un
              supplément de {euros(catalogueItem?.supplement_solo_prix ?? 5)} € s&apos;applique. À
              annoncer dans le devis, pas après. La ligne « {SUPPLEMENT_SOLO_LABEL} » a été ajoutée
              automatiquement ci-dessous, dans les Tarifs supplémentaires.
            </p>
          </div>
        )}
        {cityTourPlancher > 0 && (
          <div className="mb-3 rounded-md border border-[#C9973E]/40 bg-[#C9973E]/10 p-3">
            <p className="text-xs text-[#8B4531]">
              ⚠️ City tour réservé pour 1 seule personne — minimum normalement 2 participants. Le
              tarif de 2 personnes s&apos;applique automatiquement (+{euros(cityTourPlancher)} € déjà
              inclus dans le total ci-dessous). À annoncer dans le devis, pas après.
            </p>
          </div>
        )}
        {catalogueItem?.necessite_verif_hebergement_assouan && (
          <div className="mb-3 rounded-md border border-[#0F5C56]/30 bg-[#0F5C56]/5 p-3">
            <p className="text-xs text-[#0F5C56]">
              ℹ️ Cette activité concerne Assouan — vérifie avec le client la localisation de son
              hôtel.
            </p>
            {assouanInfoSent ? (
              <p className="mt-1 text-xs font-medium text-emerald-700">
                ✓ Info envoyée, en attente de vérification par Sylvie.
              </p>
            ) : (
              <button
                type="button"
                onClick={() => setAssouanAlertOpen(true)}
                className="mt-1 text-xs font-medium text-[#0F5C56] underline"
              >
                Voir l&apos;info à donner au client
              </button>
            )}
          </div>
        )}
        {assouanAlertOpen && (
          <AssouanHebergementAlert
            nomActivite={catalogueItem?.nom || r.nom_activite}
            onClose={() => setAssouanAlertOpen(false)}
            onConfirmerInfo={async () => {
              await onAssouanVerification(catalogueItem?.nom || r.nom_activite, r.id);
              setAssouanInfoSent(true);
              setAssouanAlertOpen(false);
            }}
          />
        )}
        {isTransfert && (
          <div className="mb-3 rounded-md border border-neutral-200 p-3">
            <p className="mb-2 text-xs font-medium text-neutral-500">
              Transfert : le prix est un forfait selon la zone de l&apos;hôtel et le véhicule
              utilisé, pas par personne.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={r.zone_transfert}
                onChange={(e) => {
                  const zone = e.target.value;
                  const match = matchTransfertTarif(zone, r.vehicule_transfert);
                  onUpdateReservation(r.id, {
                    zone_transfert: zone,
                    ...(match
                      ? { tarif_mode: "groupe", prix_groupe_base: match.prix }
                      : {}),
                  });
                }}
                className="input"
              >
                <option value="">— Zone de l&apos;hôtel —</option>
                {zonesTransfertDisponibles.map((z) => (
                  <option key={z}>{z}</option>
                ))}
              </select>
              <select
                value={r.vehicule_transfert}
                onChange={(e) => {
                  const vehicule = e.target.value;
                  const match = matchTransfertTarif(r.zone_transfert, vehicule);
                  onUpdateReservation(r.id, {
                    vehicule_transfert: vehicule,
                    ...(match
                      ? { tarif_mode: "groupe", prix_groupe_base: match.prix }
                      : {}),
                  });
                }}
                className="input"
              >
                <option value="">— Véhicule —</option>
                {VEHICULES_TRANSFERT.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </div>
            {nbAd + nbEnf + nbBebe > 8 && (
              <p className="mt-2 text-xs font-medium text-orange-700">
                ⚠ {nbAd + nbEnf + nbBebe} personnes — au-delà de 8, aucun van standard ne suffit :
                le tarif catalogue ne vaut plus, à confirmer avant d&apos;envoyer.
              </p>
            )}
            {r.zone_transfert && r.vehicule_transfert && !matchTransfertTarif(r.zone_transfert, r.vehicule_transfert) && (
              <p className="mt-2 text-xs font-medium text-red-600">
                ⚠ Aucun tarif défini dans le catalogue pour cette zone + ce véhicule — saisis le
                prix forfait à la main ci-dessous.
              </p>
            )}
          </div>
        )}
        <div className="mb-2 flex gap-2">
          <button
            type="button"
            onClick={() => onUpdateReservation(r.id, { tarif_mode: "personne" })}
            className={`rounded-full border px-3 py-1 text-xs ${
              r.tarif_mode !== "groupe"
                ? "border-[#171717] bg-[#171717] text-white"
                : "border-neutral-300 text-neutral-600"
            }`}
          >
            Tarif par personne
          </button>
          <button
            type="button"
            onClick={() => {
              // Pré-remplit avec les participants déjà choisis à l'étape
              // précédente — l'employée n'a pas à ressaisir des nombres
              // qu'elle vient déjà de sélectionner. Le forfait de base
              // couvre déjà prix_groupe_base_pax personnes, donc seuls les
              // adultes au-delà comptent en supplément.
              const { extra1, extraEnfants, extraBebes } = groupeExtraCounts(
                nbAd,
                nbEnf,
                catalogueItem?.prix_groupe_base_pax ?? 0,
                nbBebe
              );
              onUpdateReservation(r.id, {
                tarif_mode: "groupe",
                participants_extra1: extra1,
                participants_extra_enfants: extraEnfants,
                participants_extra_bebes: extraBebes,
              });
            }}
            className={`rounded-full border px-3 py-1 text-xs ${
              r.tarif_mode === "groupe"
                ? "border-[#C9973E] bg-[#C9973E] text-white"
                : "border-neutral-300 text-neutral-600"
            }`}
          >
            Forfait groupe
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {r.tarif_mode !== "groupe" ? (
            <>
              {nbAd > 0 && (
                <Field label="PU adulte (€)">
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      value={r.pu_adulte}
                      onChange={(e) => onUpdateReservation(r.id, { pu_adulte: Number(e.target.value) })}
                      className="input w-20"
                    />
                    <span className="text-xs text-neutral-400">x</span>
                    <input
                      type="number"
                      min={0}
                      value={nbAd}
                      onChange={(e) => onUpdateReservation(r.id, toCustomPatch({ participants_adultes: Number(e.target.value) }))}
                      className="input w-14"
                    />
                  </div>
                </Field>
              )}
              {nbEnf > 0 && (
                <Field label="PU enfant (€)">
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      value={r.pu_enfant}
                      onChange={(e) => onUpdateReservation(r.id, { pu_enfant: Number(e.target.value) })}
                      className="input w-20"
                    />
                    <span className="text-xs text-neutral-400">x</span>
                    <input
                      type="number"
                      min={0}
                      value={nbEnf}
                      onChange={(e) => onUpdateReservation(r.id, toCustomPatch({ participants_enfants: Number(e.target.value) }))}
                      className="input w-14"
                    />
                  </div>
                </Field>
              )}
              {nbBebe > 0 && (
                <Field label="PU bébé (€)">
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      value={r.pu_bebe}
                      onChange={(e) => onUpdateReservation(r.id, { pu_bebe: Number(e.target.value) })}
                      className="input w-20"
                    />
                    <span className="text-xs text-neutral-400">x</span>
                    <input
                      type="number"
                      min={0}
                      value={nbBebe}
                      onChange={(e) => onUpdateReservation(r.id, toCustomPatch({ participants_bebes: Number(e.target.value) }))}
                      className="input w-14"
                    />
                  </div>
                </Field>
              )}
              {nbAcc > 0 && (
                <Field label="PU accompagnateur (€)">
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      value={r.pu_accompagnateur}
                      onChange={(e) =>
                        onUpdateReservation(r.id, { pu_accompagnateur: Number(e.target.value) })
                      }
                      className="input w-20"
                    />
                    <span className="text-xs text-neutral-400">x</span>
                    <input
                      type="number"
                      min={0}
                      value={nbAcc}
                      onChange={(e) =>
                        onUpdateReservation(r.id, { participants_accompagnateurs: Number(e.target.value) })
                      }
                      className="input w-14"
                    />
                  </div>
                </Field>
              )}
              {nbEnf3 > 0 && (
                <Field
                  label={
                    isMontgolfiereActivity(catalogueItem?.nom || r.nom_activite)
                      ? "PU 4-7 ans, visites sans montgolfière (€)"
                      : "PU enfant 2-3 ans (€)"
                  }
                >
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      value={r.pu_enfant_3ans}
                      onChange={(e) =>
                        onUpdateReservation(r.id, { pu_enfant_3ans: Number(e.target.value) })
                      }
                      className="input w-20"
                    />
                    <span className="text-xs text-neutral-400">x</span>
                    <input
                      type="number"
                      min={0}
                      value={nbEnf3}
                      onChange={(e) =>
                        onUpdateReservation(r.id, { participants_enfants_3ans: Number(e.target.value) })
                      }
                      className="input w-14"
                    />
                  </div>
                </Field>
              )}
              {nbAd === 0 && nbEnf === 0 && nbBebe === 0 && nbAcc === 0 && nbEnf3 === 0 && (
                <p className="col-span-2 text-sm text-neutral-400">
                  Aucun participant à tarifer pour l&apos;instant — vérifie l&apos;étape précédente.
                </p>
              )}
            </>
          ) : (
            <>
              {isMixQuadBuggy && (
                <div
                  className={`col-span-2 rounded-md border p-2 ${
                    mixQuadBuggyMissing && validationError
                      ? "border-red-300 bg-red-50"
                      : "border-[#EF9F27] bg-[#FAEEDA]"
                  }`}
                >
                  <p className="mb-2 text-xs font-medium text-neutral-500">
                    Nombre de véhicules — {PRIX_QUAD_MIX} €/quad, {PRIX_BUGGY_NORMAL_MIX} €/buggy,{" "}
                    {PRIX_BUGGY_FAMILLE_MIX} €/buggy famille
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    <Field label="Quad">
                      <input
                        type="number"
                        min={0}
                        value={r.nb_quad ?? ""}
                        onChange={(e) =>
                          updateMixQuadBuggy({
                            nb_quad: e.target.value === "" ? null : Number(e.target.value),
                          })
                        }
                        className="input w-20"
                      />
                    </Field>
                    <Field label="Buggy normal">
                      <input
                        type="number"
                        min={0}
                        value={r.nb_buggy_normal ?? ""}
                        onChange={(e) =>
                          updateMixQuadBuggy({
                            nb_buggy_normal: e.target.value === "" ? null : Number(e.target.value),
                          })
                        }
                        className="input w-20"
                      />
                    </Field>
                    <Field label="Buggy famille">
                      <input
                        type="number"
                        min={0}
                        value={r.nb_buggy_famille ?? ""}
                        onChange={(e) =>
                          updateMixQuadBuggy({
                            nb_buggy_famille: e.target.value === "" ? null : Number(e.target.value),
                          })
                        }
                        className="input w-20"
                      />
                    </Field>
                  </div>
                </div>
              )}
              <div className="col-span-2 rounded-md border border-[#EF9F27] bg-[#FAEEDA] p-2">
                <Field label="Prix forfait de base (€)">
                  <input
                    type="number"
                    value={r.prix_groupe_base}
                    onChange={(e) =>
                      onUpdateReservation(r.id, { prix_groupe_base: Number(e.target.value) })
                    }
                    className="input w-28"
                  />
                </Field>
              </div>
              <div
                className={`col-span-2 rounded-md border p-2 ${
                  (Number(r.participants_extra1) || 0) > 0
                    ? "border-[#EF9F27] bg-[#FAEEDA]"
                    : "border-neutral-200 opacity-50"
                }`}
              >
                <Field label="PU personne supp. (€)">
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      value={r.prix_groupe_extra1}
                      onChange={(e) =>
                        onUpdateReservation(r.id, { prix_groupe_extra1: Number(e.target.value) })
                      }
                      className="input w-20"
                    />
                    <span className="text-xs text-neutral-400">x</span>
                    <input
                      type="number"
                      min={0}
                      value={r.participants_extra1}
                      onChange={(e) =>
                        onUpdateReservation(r.id, { participants_extra1: Number(e.target.value) })
                      }
                      className="input w-16"
                    />
                    <span className="text-xs text-neutral-500">personne(s)</span>
                  </div>
                </Field>
              </div>
              {nbEnf > 0 && (
                <div
                  className={`col-span-2 rounded-md border p-2 ${
                    (Number(r.participants_extra_enfants) || 0) > 0
                      ? "border-[#EF9F27] bg-[#FAEEDA]"
                      : "border-neutral-200 opacity-50"
                  }`}
                >
                  <Field label="PU enfant supp. (€)">
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        value={r.prix_groupe_extra_enfant}
                        onChange={(e) =>
                          onUpdateReservation(r.id, { prix_groupe_extra_enfant: Number(e.target.value) })
                        }
                        className="input w-20"
                      />
                      <span className="text-xs text-neutral-400">x</span>
                      <input
                        type="number"
                        min={0}
                        value={r.participants_extra_enfants}
                        onChange={(e) =>
                          onUpdateReservation(r.id, { participants_extra_enfants: Number(e.target.value) })
                        }
                        className="input w-16"
                      />
                      <span className="text-xs text-neutral-500">enfant(s)</span>
                    </div>
                  </Field>
                </div>
              )}
              {nbBebe > 0 && (
                <div
                  className={`col-span-2 rounded-md border p-2 ${
                    (Number(r.participants_extra_bebes) || 0) > 0
                      ? "border-[#EF9F27] bg-[#FAEEDA]"
                      : "border-neutral-200 opacity-50"
                  }`}
                >
                  <Field label="PU bébé supp. (€)">
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        value={r.pu_bebe}
                        onChange={(e) => onUpdateReservation(r.id, { pu_bebe: Number(e.target.value) })}
                        className="input w-20"
                      />
                      <span className="text-xs text-neutral-400">x</span>
                      <input
                        type="number"
                        min={0}
                        value={r.participants_extra_bebes}
                        onChange={(e) =>
                          onUpdateReservation(r.id, { participants_extra_bebes: Number(e.target.value) })
                        }
                        className="input w-16"
                      />
                      <span className="text-xs text-neutral-500">bébé(s)</span>
                    </div>
                  </Field>
                </div>
              )}
            </>
          )}
        </div>
        <p className="mt-1 text-xs text-neutral-400">
          Pour une réduction, ajuste directement les prix unitaires ci-dessus.
        </p>

        <div className="mt-3">
          <p className="mb-1 text-xs font-medium text-neutral-500">
            PU supplémentaire (accompagnateur, passager, bébé…)
          </p>
          {tarifs.map((t) => (
            <div key={t.id} className="mb-2 flex flex-wrap items-center gap-2">
              <input
                placeholder="Ex. Accompagnateur"
                value={t.label}
                onChange={(e) => onUpdateTarif(r.id, t.id, { label: e.target.value })}
                className="input min-w-[160px] flex-1"
              />
              <input
                type="number"
                placeholder="PU €"
                value={t.pu}
                onChange={(e) => onUpdateTarif(r.id, t.id, { pu: Number(e.target.value) })}
                className="input w-24"
              />
              <span className="text-xs text-neutral-400">×</span>
              <input
                type="number"
                min={0}
                placeholder="Qté"
                value={t.quantite}
                onChange={(e) => onUpdateTarif(r.id, t.id, { quantite: Number(e.target.value) })}
                className="input w-16"
              />
              <span className="font-amounts w-20 text-right text-xs text-neutral-500">
                {euros((Number(t.quantite) || 0) * (Number(t.pu) || 0))} €
              </span>
              <button onClick={() => onDeleteTarif(r.id, t.id)} className="text-red-600">
                ✕
              </button>
            </div>
          ))}
          {catTarifs
            .filter((ct) => !tarifs.some((t) => t.label === ct.label))
            .map((ct) => (
              <button
                key={ct.id}
                type="button"
                onClick={() => onAddTarif(r.id, { label: ct.label, pu: ct.pu })}
                className="mb-2 mr-2 rounded-full border border-dashed border-neutral-300 px-3 py-1 text-xs text-neutral-500 hover:border-[#171717] hover:text-[#171717]"
              >
                + {ct.label} ({euros(ct.pu)} €)
              </button>
            ))}
          <button
            type="button"
            onClick={() => onAddTarif(r.id)}
            className="text-xs text-[#171717] hover:underline"
          >
            + Ajouter un PU supplémentaire
          </button>
        </div>

        <div className="mt-4 border-t border-[#666666]/10 pt-3 text-sm">
          {isGrandEgyptianMuseum(r.site_caire) && (
            <div className="mb-1 text-xs text-neutral-500">
              dont {euros(nbAd * 20 + nbEnf * 10)} € de supplément Grand Egyptian Museum
            </div>
          )}
          <span>
            Total activité : <strong>{euros(total)} €</strong>
            {breakdown.length > 0 && (
              <span className="text-xs text-neutral-400">
                {" "}
                (= {breakdown.map((line) => `${euros(line.amount)} (${line.label})`).join(" + ")})
              </span>
            )}
          </span>
        </div>

        {validationError && hauteSaisonMismatch && (
          <div className="mt-3 rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">
            ⚠ Cette date tombe en haute saison ({catalogueItem?.haute_saison_debut} au{" "}
            {catalogueItem?.haute_saison_fin}) — le tarif doit être {hauteSaison?.pu_adulte} € par
            adulte
            {nbEnf > 0 ? ` et ${hauteSaison?.pu_enfant} € par enfant` : ""}, corrige le prix
            ci-dessus pour continuer.
          </div>
        )}

        {navButtons(goNextTarifs, "Suivant — Options")}
      </>
    );
  }

  if (step === "options") {
    const iType = speedboatIleType(catalogueItem?.nom || r.nom_activite);
    const selectIle2 = (ile2: string) => {
      onUpdateReservation(r.id, {
        ile_selectionnee_2: ile2,
        ...(iType ? { nom_activite: speedboatIleTitre(iType, r.ile_selectionnee, ile2) } : {}),
      });
    };
    // Croisières au fil du Nil : Parachute/2ème île/Privatif n'ont aucun
    // sens ici (activités bateau) — Montgolfière/Abu Simbel/transferts ont
    // en plus lieu à une date différente de la croisière (voir plus bas).
    const estCroisiere = isCroisiere(r.nom_activite);
    const presetsAffiches = estCroisiere
      ? OPTIONS_PRESETS.filter((p) => !["Parachute", "2ème île", "Privatif"].includes(p))
      : OPTIONS_PRESETS;
    const { nbAd: nbAdOptions, nbEnf: nbEnfOptions } = participantsFor(r, client);
    // Les 4 noms codés en dur couvrent les presets historiques (voir
    // OPTIONS_PRESETS) — mais une option créée dans le Catalogue avec
    // mode="personne" (CatalogueView.tsx) doit se multiplier par le nombre
    // de participants elle aussi, quel que soit son nom : sans ce second
    // test, toute nouvelle option "par personne" ajoutée par Direction en
    // dehors de ces 4 noms se facturait à tort en montant fixe (aucun champ
    // quantité ne s'affichait pour la corriger).
    const isQuantitePersonne = (nom: string) =>
      nom === "Parachute" ||
      nom === "Montgolfière" ||
      nom === "Abu Simbel" ||
      nom === "Privatif" ||
      isDeuxiemeIleOption(nom) ||
      catOptions.some((co) => co.nom === nom && co.mode === "personne");

    const carteLieePour = (nomOption: string) =>
      reservations.find((rr) => rr.parent_reservation_id === r.id && rr.nom_activite === nomOption);

    const confirmerDateOption = async (nomOption: string, date: string) => {
      const opt = options.find((o) => o.nom === nomOption);
      const newId = await onAddReservation({ skipAvoirPrompt: true });
      if (!newId) return;
      const pricing = CROISIERE_OPTION_PRICING[nomOption] || {};
      onUpdateReservation(newId, {
        nom_activite: nomOption,
        date_debut: date,
        parent_reservation_id: r.id,
        transfert_inclus: true,
        ...(pricing.tarif_mode === "personne"
          ? {
              participants_mode: "custom",
              participants_adultes: opt?.quantite || nbAdOptions + nbEnfOptions,
              participants_enfants: 0,
            }
          : { participants_mode: "tous" }),
        ...pricing,
      });
    };

    const supprimerOption = (o: ReservationOption) => {
      const carte = carteLieePour(o.nom);
      if (carte) onDeleteReservation(carte.id);
      onDeleteOption(r.id, o.id);
    };

    const optionsEnAttenteDeDate = estCroisiere
      ? options.filter((o) => CROISIERE_OPTION_NOMS.includes(o.nom) && !carteLieePour(o.nom))
      : [];

    return wrap(
      <>
        {alertePoidsParachute && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
            <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
              <p className="mb-3 text-sm font-semibold text-[#171717]">⚠️ Poids des participants</p>
              <p className="mb-4 text-sm leading-relaxed text-[#171717]">
                Pense à bien demander le poids de chaque participant avant de confirmer le
                parachute ascensionnel — c&apos;est le prestataire qui l&apos;exige.
                <br />
                <br />
                Tarif : <strong>15 €/pers.</strong> en tandem (à deux), <strong>20 €/pers.</strong>{" "}
                si les deux pèsent plus de 155 kg ensemble, <strong>25 €</strong> pour une
                personne qui vole seule — ajuste le prix ci-dessous en fonction de la réponse.
              </p>
              <button
                type="button"
                onClick={() => setAlertePoidsParachute(false)}
                className="w-full rounded-lg bg-[#171717] px-3 py-2.5 text-sm font-medium text-white hover:opacity-90"
              >
                J&apos;ai compris
              </button>
            </div>
          </div>
        )}
        {pendingCroisiereOption && (
          <CroisiereOptionDateModal
            optionNom={pendingCroisiereOption.optionNom}
            dateProposee={pendingCroisiereOption.dateProposee}
            onCancel={() => {
              const opt = options.find((o) => o.nom === pendingCroisiereOption.optionNom);
              if (opt) onDeleteOption(r.id, opt.id);
              setPendingCroisiereOption(null);
            }}
            onConfirm={async (date) => {
              const nomOption = pendingCroisiereOption.optionNom;
              setPendingCroisiereOption(null);
              await confirmerDateOption(nomOption, date);
            }}
          />
        )}
        {options.map((o) => {
          const isCroisiereOption = estCroisiere && CROISIERE_OPTION_NOMS.includes(o.nom);
          const isParachute = o.nom === "Parachute";
          const is2emeIle = isDeuxiemeIleOption(o.nom);
          const description = catOptions.find((co) => co.nom === o.nom)?.description;
          const carte = isCroisiereOption ? carteLieePour(o.nom) : null;
          if (o.verrouille) {
            return (
              <div
                key={o.id}
                className="mb-2 flex flex-wrap items-center gap-2 rounded-md bg-neutral-50 px-2 py-1.5 text-sm"
              >
                <span className="font-medium text-[#171717]">🔒 {o.nom}</span>
                <span className="font-amounts text-xs text-neutral-500">
                  {euros(o.prix)} € x {o.quantite} = {euros((Number(o.prix) || 0) * (Number(o.quantite) || 1))} €
                </span>
                <span className="text-xs text-neutral-400">— non modifiable</span>
              </div>
            );
          }
          return (
            <div key={o.id} className="mb-2 flex flex-wrap items-center gap-2">
              <select
                value={presetsAffiches.includes(o.nom as (typeof OPTIONS_PRESETS)[number]) ? o.nom : "Autre"}
                onChange={(e) => {
                  const nom = e.target.value === "Autre" ? "" : e.target.value;
                  if (nom === "Parachute") setAlertePoidsParachute(true);
                  onUpdateOption(
                    r.id,
                    o.id,
                    nom === "Parachute" && !o.prix
                      ? // 25€ en solo, 15€/pers. de base à 2 (à monter à 20€/pers.
                        // si le poids total dépasse 155kg, voir l'alerte ci-dessous
                        // — grille confirmée par Mélanie, 2026-12-31.
                        {
                          nom,
                          prix: (o.quantite || 1) <= 1 ? 25 : 15,
                          quantite: o.quantite || 1,
                        }
                      : // 10 €/pers., comme dans le catalogue (demande de
                        // Mélanie, 2026-09-19) — sans quantite ici, le champ
                        // "Nb participants" affiché par isQuantitePersonne
                        // restait à 0 tant que l'employée n'y touchait pas,
                        // et le prix ne se multipliait jamais tout seul.
                        isDeuxiemeIleOption(nom) && !o.prix
                        ? { nom, prix: 10, quantite: o.quantite || nbAdOptions + nbEnfOptions || 1 }
                        : { nom }
                  );
                }}
                className="input"
              >
                {presetsAffiches.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
              {isCroisiereOption && carte?.statut_resa === "Annulée" && (
                <span className="text-xs font-medium text-red-600">
                  {fmtAnnulationSuffix(carte.annulation_date, carte.annulation_heure)}
                </span>
              )}
              {!presetsAffiches.includes(o.nom as (typeof OPTIONS_PRESETS)[number]) && (
                <input
                  placeholder="Préciser"
                  value={o.nom}
                  onChange={(e) => onUpdateOption(r.id, o.id, { nom: e.target.value })}
                  className="input"
                />
              )}
              <input
                type="number"
                placeholder={isQuantitePersonne(o.nom) ? "PU €" : "Prix €"}
                value={o.prix}
                onChange={(e) => onUpdateOption(r.id, o.id, { prix: Number(e.target.value) })}
                className="input w-24"
              />
              {isQuantitePersonne(o.nom) && (
                <>
                  <span className="text-xs text-neutral-400">×</span>
                  <input
                    type="number"
                    min={1}
                    placeholder="Nb participants"
                    value={o.quantite}
                    onChange={(e) => onUpdateOption(r.id, o.id, { quantite: Number(e.target.value) })}
                    className="input w-32"
                  />
                  {!isCroisiereOption && (
                    <span className="font-amounts text-xs text-neutral-500">
                      = {euros((Number(o.prix) || 0) * (Number(o.quantite) || 1))} €
                    </span>
                  )}
                </>
              )}
              <button onClick={() => supprimerOption(o)} className="text-red-600">
                ✕
              </button>
              {description && (
                <p className="w-full text-xs text-red-600">{description}</p>
              )}
              {isCroisiereOption && (
                <p className="w-full text-xs text-neutral-500">
                  {carte
                    ? `📅 Carte séparée créée le ${carte.date_debut ? new Date(carte.date_debut + "T00:00:00").toLocaleDateString("fr-FR", { day: "numeric", month: "long" }) : "?"}.`
                    : "⚠ Date à confirmer avant de continuer."}
                </p>
              )}
              {is2emeIle && (
                <div className="mt-1 flex w-full flex-wrap gap-2">
                  {SPEEDBOAT_ILES.filter((ile) => ile !== r.ile_selectionnee).map((ile) => (
                    <button
                      key={ile}
                      type="button"
                      onClick={() => selectIle2(ile)}
                      className={`rounded-md border px-3 py-1.5 text-sm font-medium ${
                        r.ile_selectionnee_2 === ile
                          ? "border-[#171717] bg-[#171717] text-white"
                          : "border-neutral-200 text-neutral-700 hover:border-[#171717]"
                      }`}
                    >
                      {ile}
                    </button>
                  ))}
                </div>
              )}
              {is2emeIle && !r.ile_selectionnee_2 && (
                <div className="w-full rounded-md bg-red-50 px-2 py-1 text-xs text-red-700">
                  ⚠ Merci de choisir la 2ème île.
                </div>
              )}
            </div>
          );
        })}
        {catOptions
          .filter((co) => !options.some((o) => o.nom === co.nom))
          .map((co) => (
            <button
              key={co.id}
              type="button"
              onClick={() => {
                const estOptionCroisiere = estCroisiere && CROISIERE_OPTION_NOMS.includes(co.nom);
                onAddOption(r.id, {
                  nom: co.nom,
                  prix: co.prix,
                  ...(isQuantitePersonne(co.nom) ? { quantite: nbAdOptions + nbEnfOptions } : {}),
                  ...(estOptionCroisiere ? { prix_compte_ailleurs: true } : {}),
                });
                if (estOptionCroisiere) {
                  const dateProposee =
                    croisiereOptionDateProposee(r.nom_activite, r.date_debut, co.nom) || r.date_debut || todayStr();
                  setPendingCroisiereOption({ optionNom: co.nom, dateProposee });
                }
              }}
              className="mb-2 mr-2 rounded-full border border-dashed border-neutral-300 px-3 py-1 text-xs text-neutral-500 hover:border-[#171717] hover:text-[#171717]"
            >
              + {co.nom} ({euros(co.prix)} € {co.mode === "groupe" ? "groupe" : "/pers."})
            </button>
          ))}
        {options.length === 0 && catOptions.length === 0 && (
          <p className="mb-2 text-sm text-neutral-400">Aucune option pour cette activité.</p>
        )}
        <div className="flex flex-wrap items-start gap-2">
          <button
            type="button"
            onClick={() => onAddOption(r.id)}
            className="rounded-md bg-[#C9973E] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90"
          >
            + Ajouter une option
          </button>
          {!r.info_importante.trim() && !showInfoImportanteInput && (
            <button
              type="button"
              onClick={() => setShowInfoImportanteInput(true)}
              title="Ajouter une info affichée en badge à côté du titre de l'activité"
              className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:opacity-90"
            >
              + Ajouter une info
            </button>
          )}
          {!r.programme_personnalise.trim() && !showProgrammeInput && (
            <button
              type="button"
              onClick={() => setShowProgrammeInput(true)}
              title="Ajouter un programme détaillé jour par jour, propre à ce client"
              className="rounded-md bg-neutral-700 px-3 py-1.5 text-sm font-medium text-white hover:opacity-90"
            >
              + Ajouter un programme
            </button>
          )}
        </div>

        {(r.info_importante.trim() || showInfoImportanteInput) && (
          <div className="mt-2 flex items-center gap-2">
            <input
              autoFocus={showInfoImportanteInput && !r.info_importante.trim()}
              value={r.info_importante}
              onChange={(e) => onUpdateReservation(r.id, { info_importante: e.target.value })}
              placeholder="Info affichée en badge à côté du titre (ex. « Anniversaire », « Allergie fruits de mer »)"
              className="input flex-1"
            />
            <button
              type="button"
              onClick={() => {
                onUpdateReservation(r.id, { info_importante: "" });
                setShowInfoImportanteInput(false);
              }}
              title="Retirer cette info"
              className="shrink-0 text-xs text-red-600 hover:underline"
            >
              Retirer
            </button>
          </div>
        )}

        {(r.programme_personnalise.trim() || showProgrammeInput) && (
          <div className="mt-2">
            <div className="mb-1 flex items-center justify-between">
              <p className="text-xs font-medium text-neutral-500">
                Programme (visible dans le détail de l&apos;activité)
              </p>
              <button
                type="button"
                onClick={() => {
                  onUpdateReservation(r.id, { programme_personnalise: "" });
                  setShowProgrammeInput(false);
                }}
                title="Retirer ce programme"
                className="shrink-0 text-xs text-red-600 hover:underline"
              >
                Retirer
              </button>
            </div>
            <textarea
              autoFocus={showProgrammeInput && !r.programme_personnalise.trim()}
              value={r.programme_personnalise}
              onChange={(e) => onUpdateReservation(r.id, { programme_personnalise: e.target.value })}
              placeholder={"Jour 1 — Visite Temple Karnak & Temple de Louxor\n08:00 Départ de votre hôtel…\n— Visite du Temple Karnak\n…"}
              rows={6}
              className="input w-full whitespace-pre-wrap"
            />
          </div>
        )}

        {optionsEnAttenteDeDate.length > 0 && (
          <div className="mt-3 rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">
            ⚠ Merci de confirmer la date de : {optionsEnAttenteDeDate.map((o) => o.nom).join(", ")} avant de
            continuer.
            <div className="mt-1 flex flex-wrap gap-2">
              {optionsEnAttenteDeDate.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() =>
                    setPendingCroisiereOption({
                      optionNom: o.nom,
                      dateProposee:
                        croisiereOptionDateProposee(r.nom_activite, r.date_debut, o.nom) || r.date_debut || todayStr(),
                    })
                  }
                  className="rounded-full border border-red-300 px-2.5 py-1 font-medium hover:bg-red-100"
                >
                  Confirmer la date de {o.nom}
                </button>
              ))}
            </div>
          </div>
        )}

        {navButtons(() => {
          if (optionsEnAttenteDeDate.length > 0) return;
          setStep("reduction");
        }, "Suivant — Réduction")}
      </>
    );
  }

  if (step === "reduction") {
    // Total hors réduction, pour afficher clairement ce qui est réduit/offert.
    const sousTotal =
      resaTotalMontant({ ...r, activite_offerte: false, reduction_montant: 0 }, client, options, tarifs);
    const reductionActive = r.activite_offerte || (Number(r.reduction_montant) || 0) > 0;
    const motifManquant = reductionActive && !r.reduction_motif.trim();
    return wrap(
      <>
        <div className="mb-3 flex gap-2">
          <button
            type="button"
            onClick={() =>
              onUpdateReservation(r.id, {
                activite_offerte: false,
                reduction_montant: 0,
                reduction_motif: "",
              })
            }
            className={`flex-1 rounded-md border px-3 py-2 text-sm font-medium ${
              !reductionActive
                ? "border-[#171717] bg-[#171717] text-white"
                : "border-neutral-200 text-neutral-700 hover:border-[#171717]"
            }`}
          >
            Passer — aucun geste
          </button>
          <button
            type="button"
            onClick={() => onUpdateReservation(r.id, { activite_offerte: false, reduction_montant: 1 })}
            className={`flex-1 rounded-md border px-3 py-2 text-sm font-medium ${
              reductionActive && !r.activite_offerte
                ? "border-[#171717] bg-[#171717] text-white"
                : "border-neutral-200 text-neutral-700 hover:border-[#171717]"
            }`}
          >
            Réduction partielle
          </button>
          <button
            type="button"
            onClick={() => onUpdateReservation(r.id, { activite_offerte: true, reduction_montant: sousTotal })}
            className={`flex-1 rounded-md border px-3 py-2 text-sm font-medium ${
              r.activite_offerte
                ? "border-[#171717] bg-[#171717] text-white"
                : "border-neutral-200 text-neutral-700 hover:border-[#171717]"
            }`}
          >
            🎁 Activité offerte
          </button>
        </div>

        {!r.activite_offerte && reductionActive && (
          <div className="mb-3 flex items-center gap-2">
            <span className="text-sm text-neutral-600">Montant de la réduction</span>
            <input
              type="number"
              min={0}
              max={sousTotal}
              value={r.reduction_montant || ""}
              onChange={(e) =>
                onUpdateReservation(r.id, {
                  reduction_montant: Math.min(Math.max(Number(e.target.value) || 0, 0), sousTotal),
                })
              }
              placeholder="0"
              className="input w-24"
            />
            <span className="text-sm text-neutral-600">€</span>
          </div>
        )}

        {reductionActive && (
          <div className="mb-3">
            <label className="mb-1 block text-xs text-neutral-500">Motif (obligatoire)</label>
            <input
              value={r.reduction_motif}
              onChange={(e) => onUpdateReservation(r.id, { reduction_motif: e.target.value })}
              placeholder="ex. geste commercial, dédommagement retard…"
              className="input w-full"
            />
            {motifManquant && (
              <p className="mt-1 text-xs text-red-600">⚠ Merci de préciser le motif avant de continuer.</p>
            )}
          </div>
        )}

        <p className="text-xs text-neutral-400">
          Total de l&apos;activité : {euros(sousTotal)} €
          {reductionActive && (
            <>
              {" "}
              → <span className="font-medium text-[#171717]">{euros(resaTotalMontant(r, client, options, tarifs))} €</span>
            </>
          )}
        </p>

        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={goBack}
            className="rounded-md border border-[#eaeaea] px-3 py-2 text-sm text-[#666666] hover:bg-[#fafafa]"
          >
            Précédent
          </button>
          <button
            type="button"
            onClick={() => {
              if (motifManquant) return;
              setStep("transfert");
            }}
            className="flex-1 rounded-md bg-[#171717] px-3 py-2 text-sm font-medium text-white hover:opacity-90"
          >
            Suivant — Transfert
          </button>
        </div>
      </>
    );
  }

  // step === "transfert"
  const total = resaTotalMontant(r, client, options, tarifs);
  const { nbAd: nbAdTransfert, nbEnf: nbEnfTransfert } = participantsFor(r, client);
  // Hôtel hors Hurghada (Sahl Hasheesh, Makadi, El Gouna, Safaga, Soma Bay…) :
  // le montant conseillé vient de la même table de référence que partout
  // ailleurs (transfert_taxes) — jamais deviné à la main par l'employée.
  const sortiesDuCircuit = sortiesTaxees(catalogueItem?.nom || r.nom_activite);
  const taxeZone =
    hotelHorsHurghadaEffectif && hotelVilleEffectif
      ? matchTransfertTaxe(taxesRef ?? [], hotelVilleEffectif, nbAdTransfert, nbEnfTransfert)
      : null;
  // Le montant conseillé est celui que l'employée doit vraiment saisir :
  // pour un circuit, la taxe de la zone × ses trois sorties à Hurghada.
  const taxeSuggeree =
    taxeZone?.type === "montant"
      ? { ...taxeZone, montant: taxeZone.montant * sortiesDuCircuit }
      : taxeZone;

  // Dernier filtre avant de vraiment terminer l'ajout — le popup Hossam a
  // déjà pu s'occuper de la date du billet, celui-ci s'occupe de l'acompte.
  // Ne se déclenche qu'à l'ajout d'une nouvelle activité (jamais en édition
  // d'une déjà en place, où l'acompte a pu être traité depuis longtemps) et
  // une seule fois par ouverture du wizard.
  const completeFinish = () => {
    if (
      !editReservationId &&
      onSuggestAcompte &&
      isLeCaireEnAvion(catalogueItem?.nom || r.nom_activite) &&
      !acompteMinAsked
    ) {
      setAcompteMinInfo(true);
      return;
    }
    onFinish(r.id);
  };

  const finishClick = () => {
    // Même garde qu'en haut (proceedAfterDate) : jamais en édition, pour la
    // même raison — sinon "Enregistrer les modifications" sur une activité
    // déjà en place repose systématiquement cette question déjà répondue.
    if (!editReservationId && isLeCaireEnAvion(catalogueItem?.nom || r.nom_activite) && !hossamAskedFinale) {
      setHossamPopup("finale");
      return;
    }
    completeFinish();
  };

  const finaliserHossam = (etape: "attente_hossam" | "a_envoyer_hossam" | null) => {
    if (etape) {
      onUpdateReservation(r.id, {
        billet_etape: etape,
        ...(etape === "attente_hossam" && !r.billet_demande_envoyee_le
          ? { billet_demande_envoyee_le: todayStr() }
          : {}),
      });
    }
    setHossamPopup(null);
    setHossamAskedFinale(true);
    const jours = joursAvant(r.date_debut);
    if (jours !== null && jours < 15) {
      setHossamUrgentAlert(true);
    } else {
      completeFinish();
    }
  };

  return wrap(
    <>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => onUpdateReservation(r.id, { transfert_inclus: true })}
          className={`rounded-full border px-3 py-1 text-xs ${
            r.transfert_inclus
              ? "border-[#171717] bg-[#171717] text-white"
              : "border-neutral-300 text-neutral-600"
          }`}
        >
          Transfert inclus
        </button>
        <button
          type="button"
          onClick={() => onUpdateReservation(r.id, { transfert_inclus: false })}
          className={`rounded-full border px-3 py-1 text-xs ${
            !r.transfert_inclus
              ? "border-[#C9973E] bg-[#C9973E] text-white"
              : "border-neutral-300 text-neutral-600"
          }`}
        >
          Taxe de transfert
        </button>
      </div>
      {noTaxeTransfert(catalogueItem?.nom || r.nom_activite) && (
        <p className="mt-2 text-xs text-neutral-500">
          Cette excursion n&apos;est pas concernée par une taxe de transfert.
        </p>
      )}
      {!isAeroportTransfertHorsHurghada(r.nom_activite) &&
        (hotelHorsHurghadaEffectif ? (
          r.transfert_inclus && (
            <div className="mt-2 flex items-center justify-between gap-2 rounded-md bg-orange-50 px-2 py-1.5 text-xs text-orange-700">
              <span>
                ⚠ N&apos;oubliez pas de remplir cette case car le client est à {hotelVilleEffectif}
                {taxeSuggeree?.type === "montant"
                  ? ` — prix conseillé : ${euros(taxeSuggeree.montant)}€.`
                  : taxeSuggeree?.type === "a_demander"
                    ? ` — montant à demander (${taxeSuggeree.note}).`
                    : "."}
              </span>
              <button
                type="button"
                onClick={() => onUpdateReservation(r.id, { transfert_inclus: false })}
                className="whitespace-nowrap rounded-md bg-orange-600 px-2 py-1 text-white hover:opacity-90"
              >
                Corriger
              </button>
            </div>
          )
        ) : (
          <div className="mt-2 rounded-md bg-green-50 px-2 py-1.5 text-xs text-green-700">
            ✔️ Cet hôtel est bien situé sur Hurghada
          </div>
        ))}
      {!r.transfert_inclus && (
        <div className="mt-2 max-w-[200px]">
          <Field label="Montant total (€)">
            <input
              type="number"
              value={r.transfert_montant}
              onChange={(e) => onUpdateReservation(r.id, { transfert_montant: Number(e.target.value) })}
              className="input"
            />
          </Field>
          {taxeSuggeree?.type === "montant" && (
            <p className="mt-1 text-[11px] text-neutral-500">
              Prix conseillé pour {hotelVilleEffectif} : {euros(taxeSuggeree.montant)}€ (déjà pré-rempli)
              {sortiesDuCircuit > 1 && taxeZone?.type === "montant"
                ? ` — ${euros(taxeZone.montant)}€ × ${SORTIES_HURGHADA_DU_CIRCUIT} sorties à Hurghada en fin de circuit`
                : ""}
              .
            </p>
          )}
          {taxeSuggeree?.type === "a_demander" && (
            <p className="mt-1 text-[11px] text-neutral-500">
              Pas de montant fixe pour {hotelVilleEffectif} : {taxeSuggeree.note}.
            </p>
          )}
        </div>
      )}

      <div className="mt-4 border-t border-[#666666]/10 pt-3 text-sm">
        {isGrandEgyptianMuseum(r.site_caire) && (
          <div className="mb-1 text-xs text-neutral-500">
            dont {euros(nbAdTransfert * 20 + nbEnfTransfert * 10)} € de supplément Grand Egyptian
            Museum
          </div>
        )}
        <div className="flex items-center justify-between">
          <span>
            Total activité : <strong>{euros(total)} €</strong>
          </span>
        </div>
      </div>

      <div className="mt-4 flex gap-2">
        <button
          type="button"
          onClick={goBack}
          className="rounded-md border border-[#eaeaea] px-3 py-2 text-sm text-[#666666] hover:bg-[#fafafa]"
        >
          Précédent
        </button>
        <button
          type="button"
          onClick={finishClick}
          className="flex-1 rounded-md bg-[#171717] px-3 py-2 text-sm font-medium text-white hover:opacity-90"
        >
          {editReservationId ? "Enregistrer les modifications" : "Ajouter l'activité"}
        </button>
      </div>

      {hossamPopup === "finale" && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div className="w-full max-w-sm rounded-[6px] border border-[#eaeaea] bg-white p-6">
            <h2 className="font-heading mb-2 text-lg font-semibold text-[#171717]">
              ✈ Billet d&apos;avion — Le Caire
            </h2>
            <p className="mb-4 text-sm text-neutral-600">
              Avez-vous prévenu Hossam pour le billet d&apos;avion ?
            </p>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => finaliserHossam("attente_hossam")}
                className="rounded-md bg-[#171717] px-3 py-2 text-left text-sm font-medium text-white hover:opacity-90"
              >
                Oui c&apos;est fait, nous attendons l&apos;acompte du client
              </button>
              <button
                type="button"
                onClick={() => finaliserHossam("a_envoyer_hossam")}
                className="rounded-md border border-neutral-300 px-3 py-2 text-left text-sm text-neutral-600 hover:bg-neutral-50"
              >
                Je m&apos;en occupe de suite
              </button>
              <button
                type="button"
                onClick={() => finaliserHossam(null)}
                className="rounded-md border border-neutral-300 px-3 py-2 text-left text-sm text-neutral-600 hover:bg-neutral-50"
              >
                Ce n&apos;est pas nécessaire pour cette date
              </button>
            </div>
          </div>
        </div>
      )}

      {hossamUrgentAlert && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/30 p-4">
          <div className="w-full max-w-sm rounded-[6px] border border-[#eaeaea] bg-white p-6">
            <h2 className="font-heading mb-2 text-lg font-semibold text-red-700">
              ⚠ Date à moins de 15 jours
            </h2>
            <p className="mb-4 text-sm text-neutral-600">
              Pour les billets d&apos;avion de moins de 15 jours, vous devez prévenir Hossam pour
              qu&apos;il bloque le billet à l&apos;avance, même avant l&apos;acompte.
            </p>
            <button
              type="button"
              onClick={() => {
                setHossamUrgentAlert(false);
                completeFinish();
              }}
              className="w-full rounded-md bg-[#171717] px-3 py-2 text-sm font-medium text-white hover:opacity-90"
            >
              OK
            </button>
          </div>
        </div>
      )}

      {acompteMinInfo &&
        (() => {
          const minimum = acompteMinimumCaireEnAvion(client);
          return (
            <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/30 p-4">
              <div className="w-full max-w-sm rounded-[6px] border border-[#eaeaea] bg-white p-6">
                <h2 className="font-heading mb-2 text-lg font-semibold text-[#171717]">
                  Acompte minimum requis
                </h2>
                <p className="mb-4 text-sm text-neutral-600">
                  Le billet du Caire est acheté immédiatement et n&apos;est pas remboursable — un
                  acompte d&apos;au moins <strong>{euros(minimum)} €</strong> doit être demandé (120€
                  par adulte, 120€ par enfant, 60€ pour un bébé de 0 à 1 an). Basé sur{" "}
                  {client.adultes} adulte(s), {client.enfants} enfant(s) et {client.bebes} bébé(s).
                </p>
                <button
                  type="button"
                  onClick={() => {
                    onSuggestAcompte?.(minimum);
                    setAcompteMinInfo(false);
                    setAcompteMinAsked(true);
                    onFinish(r.id);
                  }}
                  className="w-full rounded-md bg-[#171717] px-3 py-2 text-sm font-medium text-white hover:opacity-90"
                >
                  OK, pré-remplir l&apos;acompte
                </button>
              </div>
            </div>
          );
        })()}
    </>
  );
}
