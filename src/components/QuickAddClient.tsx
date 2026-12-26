"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useToast } from "@/components/ToastProvider";
import { useConfirm } from "@/components/ConfirmProvider";
import { ActivitesStep, Field, PaiementsStep } from "@/components/client-steps";
import HebergementSection from "@/components/clientSteps/HebergementSection";
import { AgeChips, parseAges } from "@/components/clientSteps/ContactStepPrimitives";
import PassportPhotosUpload from "@/components/PassportPhotosUpload";
import DuplicateClientModal from "@/components/DuplicateClientModal";
import { CANAL_A_PRECISER, CANAUX, RELATIONS } from "@/lib/constants";
import {
  CatalogueItem,
  CatalogueOption,
  CatalogueTarif,
  CatalogueTransfertTarif,
  Client,
  HotelReference,
  Pack,
  Reservation,
  ReservationOption,
  ReservationTarif,
  TransfertTaxe,
} from "@/lib/types";
import { matchHotel } from "@/lib/hotelHelp";
import { DuplicateMatch, findDuplicateClients } from "@/lib/duplicates";
import { estCoteProspect } from "@/lib/doublonsKommo";
import type { KommoLeadSearchResult } from "@/lib/kommoApi";

type StepId =
  | "nom"
  | "statut"
  | "canal"
  | "canal_autre"
  | "pseudo"
  | "canal_secondaire"
  | "relation"
  | "relation_autre"
  | "telephone"
  | "kommo_lien"
  | "email"
  | "passeport"
  | "infos_manquantes"
  | "date_debut"
  | "date_fin"
  | "hotel"
  | "adultes"
  | "enfants"
  | "ages_enfants"
  | "bebes"
  | "ages_bebes"
  | "ados"
  | "activites"
  | "paiements"
  | "done";

// Contact puis Séjour, un champ à la fois — beaucoup de champs à remplir
// dans un dossier, on les fait défiler un par un plutôt qu'un long
// formulaire. Les étapes conditionnelles (canal_autre, pseudo…) ne
// s'insèrent que si la réponse précédente les rend pertinentes.
// Activités et Paiements sont trop imbriqués (éditeur de réservation,
// règle du solde unique) pour être redécoupés sans risque — on réutilise
// les écrans existants du dossier tels quels, comme deux étapes de plus.
// Le nombre d'enfants/bébés est saisi à l'étape précédente (compteur) —
// prépare la liste de puces d'âge avec ce nombre d'entrées par défaut
// (plutôt que de partir d'une liste vide qu'il faudrait remplir soi-même),
// en gardant les âges déjà choisis si on revient sur cette étape.
function fillAges(text: string | undefined, count: number, defaultAge: number): number[] {
  const current = parseAges(text || "");
  if (current.length === count) return current;
  return Array.from({ length: count }, (_, i) => current[i] ?? defaultAge);
}

// Le téléphone passe en PREMIER et devient obligatoire (demande de
// Mélanie, 2026-12-26). C'est lui qui permet de reconnaître une carte
// prospect déjà ouverte et de la reprendre, au lieu de créer un second
// dossier à côté — la cause de tous les doublons prospect/client. Il
// était jusqu'ici demandé au milieu du pas-à-pas, bien après la création
// de la fiche : trop tard pour servir à quoi que ce soit.
function buildSteps(a: Partial<Client>): StepId[] {
  const steps: StepId[] = ["telephone", "nom", "statut", "canal"];
  if (a.canal === "Autre") steps.push("canal_autre");
  if (a.canal === "Instagram" || a.canal === "TikTok") steps.push("pseudo");
  steps.push("canal_secondaire");
  steps.push("relation");
  if (a.relation_grace_a === "Autre") steps.push("relation_autre");
  // Étape encore proposée pour relier la conversation Kommo si elle existe,
  // mais plus bloquante — ça empêchait de créer le dossier quand aucun lead
  // ne correspondait ou que la recherche ne le trouvait pas (demande de
  // Mélanie, 2026-12-09, annule l'obligation posée le 2026-09-19).
  if (a.canal !== "Email") steps.push("kommo_lien");
  steps.push("email", "passeport", "infos_manquantes");
  steps.push("date_debut", "date_fin", "hotel", "adultes", "enfants");
  if ((a.enfants ?? 0) > 0) steps.push("ages_enfants");
  steps.push("bebes");
  if ((a.bebes ?? 0) > 0) steps.push("ages_bebes");
  steps.push("ados", "activites", "paiements", "done");
  return steps;
}

const CONTACT_STEPS: StepId[] = [
  "telephone",
  "nom",
  "statut",
  "canal",
  "canal_autre",
  "pseudo",
  "canal_secondaire",
  "relation",
  "relation_autre",
  "kommo_lien",
  "email",
  "passeport",
  "infos_manquantes",
];

const WIDE_STEPS: StepId[] = ["activites", "paiements"];

function sectionLabel(step: StepId): string {
  if (CONTACT_STEPS.includes(step)) return "Contact";
  if (step === "activites") return "Activités";
  if (step === "paiements") return "Paiements";
  return "Séjour";
}

export default function QuickAddClient({
  onCreate,
  onUpdateClient,
  clients = [],
  onDeleteClient,
  onFusionner,
  onOpenClient,
  defaultStatut = "Prospect",
}: {
  onCreate: (fields: {
    nom: string;
    telephone: string;
    canal: string;
    statut: "Prospect" | "Client confirmé";
  }) => Promise<Client | null>;
  onUpdateClient: (id: string, patch: Partial<Client>) => void;
  clients?: Client[];
  onDeleteClient?: (id: string) => Promise<boolean> | void;
  /** Reprend une carte prospect dans le dossier en cours de création : le
      lead Kommo, le résumé et l'historique passent sur le nouveau dossier,
      la carte est archivée (voir fusionnerClients côté AppShell). */
  onFusionner?: (idGarde: string, idRetire: string) => Promise<void>;
  onOpenClient?: (id: string) => void;
  defaultStatut?: "Prospect" | "Client confirmé";
}) {
  const supabase = createClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [stepIdx, setStepIdx] = useState(0);
  const [nomDraft, setNomDraft] = useState("");
  const [clientId, setClientId] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Partial<Client>>({});
  const [dupMatches, setDupMatches] = useState<DuplicateMatch[]>([]);
  // La carte prospect reprise à l'étape du téléphone — sert à le dire
  // clairement à la conseillère plutôt que de la reprendre en silence.
  const [carteReprise, setCarteReprise] = useState<Client | null>(null);
  const [infoOptions, setInfoOptions] = useState<string[]>([]);
  const [newInfoLabel, setNewInfoLabel] = useState("");
  const [kommoQuery, setKommoQuery] = useState("");
  const [kommoResults, setKommoResults] = useState<KommoLeadSearchResult[]>([]);
  const [kommoSearching, setKommoSearching] = useState(false);
  const [kommoLinkedName, setKommoLinkedName] = useState("");
  const [hotelsRef, setHotelsRef] = useState<HotelReference[]>([]);
  const [taxesRef, setTaxesRef] = useState<TransfertTaxe[]>([]);
  const [catalogue, setCatalogue] = useState<CatalogueItem[]>([]);
  const [catalogueTarifs, setCatalogueTarifs] = useState<Record<string, CatalogueTarif[]>>({});
  const [transfertTarifs, setTransfertTarifs] = useState<Record<string, CatalogueTransfertTarif[]>>(
    {}
  );
  const [catalogueOptions, setCatalogueOptions] = useState<Record<string, CatalogueOption[]>>({});
  const [packs, setPacks] = useState<Pack[]>([]);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [resaOptions, setResaOptions] = useState<Record<string, ReservationOption[]>>({});
  const [resaTarifs, setResaTarifs] = useState<Record<string, ReservationTarif[]>>({});

  useEffect(() => {
    if (!open) return;
    (async () => {
      const [
        { data: h },
        { data: t },
        { data: opts },
        { data: cat },
        { data: catTarifs },
        { data: transfertTarifsData },
        { data: catOptions },
        { data: packsData },
      ] = await Promise.all([
        supabase.from("hotels_reference").select("*"),
        supabase.from("transfert_taxes").select("*"),
        supabase.from("infos_manquantes_options").select("label").order("created_at", { ascending: true }),
        supabase.from("catalogue_activites").select("*").order("created_at", { ascending: false }),
        supabase.from("catalogue_tarifs").select("*"),
        supabase.from("transfert_tarifs").select("*").order("ordre", { ascending: true }),
        supabase.from("catalogue_options").select("*"),
        supabase.from("packs").select("*").order("ordre", { ascending: true }),
      ]);
      setPacks((packsData as Pack[]) || []);
      setHotelsRef((h as HotelReference[]) || []);
      setTaxesRef((t as TransfertTaxe[]) || []);
      const fetched = ((opts as { label: string }[]) || []).map((o) => o.label);
      setInfoOptions(
        fetched.length
          ? fetched
          : ["Complet", "Room number", "Date de RDV", "Numéro WhatsApp", "Billets d'avion", "Passeport", "Acompte PayPal", "Localisation", "Ticket de train"]
      );
      setCatalogue((cat as CatalogueItem[]) || []);
      const groupedCatTarifs: Record<string, CatalogueTarif[]> = {};
      ((catTarifs as CatalogueTarif[]) || []).forEach((t2) => {
        groupedCatTarifs[t2.catalogue_item_id] = [...(groupedCatTarifs[t2.catalogue_item_id] || []), t2];
      });
      setCatalogueTarifs(groupedCatTarifs);
      const groupedTransfertTarifs: Record<string, CatalogueTransfertTarif[]> = {};
      ((transfertTarifsData as CatalogueTransfertTarif[]) || []).forEach((t3) => {
        groupedTransfertTarifs[t3.catalogue_item_id] = [
          ...(groupedTransfertTarifs[t3.catalogue_item_id] || []),
          t3,
        ];
      });
      setTransfertTarifs(groupedTransfertTarifs);
      const groupedCatOptions: Record<string, CatalogueOption[]> = {};
      ((catOptions as CatalogueOption[]) || []).forEach((o2) => {
        groupedCatOptions[o2.catalogue_item_id] = [...(groupedCatOptions[o2.catalogue_item_id] || []), o2];
      });
      setCatalogueOptions(groupedCatOptions);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const reset = () => {
    setOpen(false);
    setStepIdx(0);
    setNomDraft("");
    setClientId(null);
    setAnswers({});
    setCarteReprise(null);
    setNewInfoLabel("");
    setReservations([]);
    setResaOptions({});
    setResaTarifs({});
    setDupMatches([]);
    setKommoQuery("");
    setKommoResults([]);
    setKommoLinkedName("");
  };

  const patch = (fields: Partial<Client>) => {
    setAnswers((prev) => ({ ...prev, ...fields }));
    if (clientId) onUpdateClient(clientId, fields);
  };

  // Ajoute un hôtel à hotels_reference (HELP) — utilisé à la fois par
  // l'étape "hotel" du pas-à-pas et par HebergementSection (circuit
  // multi-hôtels / Airbnb, voir le step "hotel" plus bas).
  const addHotelRef = async (nom: string, ville: string) => {
    const { data, error } = await supabase
      .from("hotels_reference")
      .insert({ nom, ville, sur_hurghada: ville === "Hurghada" })
      .select()
      .single();
    if (!error && data) {
      setHotelsRef((prev) => [...prev, data as HotelReference]);
      return;
    }
    // Déjà répertorié sous un nom identique (index unique sur
    // hotels_reference) — pas une vraie erreur : on récupère juste la
    // fiche existante au lieu d'en recréer une, pour débloquer le pas suivant.
    if (error?.code === "23505") {
      const { data: existing } = await supabase
        .from("hotels_reference")
        .select("*")
        .ilike("nom", nom)
        .maybeSingle();
      if (existing) {
        setHotelsRef((prev) => (prev.some((h) => h.id === existing.id) ? prev : [...prev, existing as HotelReference]));
      }
    } else {
      toast("Échec de l'ajout de l'hôtel.");
    }
  };

  const handleBusEscalation = async (nomActivite: string, reservationId: string | null) => {
    if (!clientId) return;
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;
    const { data: prof } = await supabase
      .from("profiles")
      .select("prenom, email")
      .eq("id", user.id)
      .single();
    const employeNom = prof?.prenom || (prof?.email || "").split("@")[0] || "Quelqu'un de l'équipe";
    await supabase.from("bus_escalations").insert({
      client_id: clientId,
      client_nom: answers.nom || "",
      reservation_id: reservationId,
      nom_activite: nomActivite,
      employe_id: user.id,
      employe_nom: employeNom,
    });
  };

  const handleAcompteAlerte = async (
    montantMinimum: number,
    montantSaisi: number,
    nomActivite: string,
    reservationId: string | null
  ) => {
    if (!clientId) return;
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;
    const { data: prof } = await supabase
      .from("profiles")
      .select("prenom, email")
      .eq("id", user.id)
      .single();
    const employeNom = prof?.prenom || (prof?.email || "").split("@")[0] || "Quelqu'un de l'équipe";
    await supabase.from("acompte_alertes").insert({
      client_id: clientId,
      client_nom: answers.nom || "",
      reservation_id: reservationId,
      nom_activite: nomActivite,
      montant_minimum: montantMinimum,
      montant_saisi: montantSaisi,
      employe_id: user.id,
      employe_nom: employeNom,
    });
  };

  const handleAssouanVerification = async (nomActivite: string, reservationId: string) => {
    if (!clientId) return;
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;
    const { data: prof } = await supabase
      .from("profiles")
      .select("prenom, email")
      .eq("id", user.id)
      .single();
    const employeNom = prof?.prenom || (prof?.email || "").split("@")[0] || "Quelqu'un de l'équipe";
    // Même garde-fou que ClientDetail.tsx : revenir en arrière dans ce
    // pas-à-pas puis re-cliquer réinsérerait sinon une demande identique.
    const { data: existante } = await supabase
      .from("assouan_verifications")
      .select("id")
      .eq("client_id", clientId)
      .eq("reservation_id", reservationId)
      .eq("statut", "en_attente")
      .limit(1);
    if (existante && existante.length > 0) return;
    await supabase.from("assouan_verifications").insert({
      client_id: clientId,
      client_nom: answers.nom || "",
      reservation_id: reservationId,
      nom_activite: nomActivite,
      employe_id: user.id,
      employe_nom: employeNom,
    });
  };

  const handleJourEscalation = async (
    nomActivite: string,
    reservationId: string,
    dateChoisie: string,
    jourChoisi: string,
    joursDisponibles: string[]
  ) => {
    if (!clientId) return;
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;
    const { data: prof } = await supabase
      .from("profiles")
      .select("prenom, email")
      .eq("id", user.id)
      .single();
    const employeNom = prof?.prenom || (prof?.email || "").split("@")[0] || "Quelqu'un de l'équipe";
    // Même garde-fou que ClientDetail.tsx : revenir en arrière dans ce
    // pas-à-pas puis redemander l'autorisation réinsérerait sinon une
    // demande identique.
    const { data: existante } = await supabase
      .from("jour_escalations")
      .select("id")
      .eq("client_id", clientId)
      .eq("reservation_id", reservationId)
      .eq("statut", "en_attente")
      .limit(1);
    if (existante && existante.length > 0) return;
    await supabase.from("jour_escalations").insert({
      client_id: clientId,
      client_nom: answers.nom || "",
      reservation_id: reservationId,
      nom_activite: nomActivite,
      date_choisie: dateChoisie,
      jour_choisi: jourChoisi,
      jours_disponibles: joursDisponibles,
      employe_id: user.id,
      employe_nom: employeNom,
    });
  };

  const steps = buildSteps(answers);
  const step = steps[stepIdx];

  const goNext = async () => {
    // Première étape : le numéro décide de la suite. Une carte prospect
    // qui porte ce numéro (ou ce pseudo) EST cette personne — on la
    // reprend telle quelle au lieu d'ouvrir un second dossier à côté.
    // Elle garde son lead Kommo, son résumé de conversation et son
    // historique de relances ; rien n'est dupliqué, donc rien à
    // fusionner plus tard.
    if (step === "telephone" && !clientId) {
      const tel = (answers.telephone || "").trim();
      if (!tel) return;
      const aRepondre = findDuplicateClients(
        { telephone: tel, pseudo_contact: answers.pseudo_contact },
        clients
      );
      const carte = aRepondre.find((m) => estCoteProspect(m.client))?.client;
      if (carte) {
        setCreating(true);
        try {
          // "Passer en client confirmé", en somme : la carte devient le
          // dossier. nom_verrouille est posé par updateClientById, donc
          // Kommo ne réécrasera plus le nom.
          await onUpdateClient(carte.id, { statut: defaultStatut, telephone: tel });
          setClientId(carte.id);
          setAnswers({ ...carte, statut: defaultStatut, telephone: tel });
          setNomDraft(carte.nom || "");
          setCarteReprise(carte);
          setStepIdx(steps.indexOf("nom"));
        } finally {
          setCreating(false);
        }
        return;
      }
      // Pas de carte prospect, mais un dossier confirmé avec ce numéro :
      // on ne crée rien en silence, on montre la fiche existante.
      if (aRepondre.length > 0) {
        setDupMatches(aRepondre);
        return;
      }
      setStepIdx((i) => Math.min(i + 1, steps.length - 1));
      return;
    }

    if (step === "nom") {
      if (!nomDraft.trim()) return;
      // Carte prospect reprise : la fiche existe déjà, on met juste son
      // nom à jour — surtout pas de seconde fiche.
      if (clientId) {
        patch({ nom: nomDraft.trim() });
        setStepIdx((i) => Math.min(i + 1, steps.length - 1));
        return;
      }
      setCreating(true);
      try {
        const created = await onCreate({
          nom: nomDraft.trim(),
          telephone: (answers.telephone || "").trim(),
          // Pas de canal par défaut : l'étape juste après le demande.
          // "WhatsApp" écrit d'office finissait par rester (migration 0240).
          canal: CANAL_A_PRECISER,
          statut: defaultStatut,
        });
        if (!created) return;
        setClientId(created.id);
        setAnswers(created);
        setDupMatches(findDuplicateClients({ nom: created.nom }, clients, created.id));
        setStepIdx((i) => Math.min(i + 1, steps.length - 1));
      } catch {
        toast("Impossible de créer le client — réessaie.");
      } finally {
        setCreating(false);
      }
      return;
    }
    if (step === "pseudo" && (answers.pseudo_contact || "").trim()) {
      setDupMatches(findDuplicateClients({ pseudo_contact: answers.pseudo_contact }, clients, clientId));
    }
    setStepIdx((i) => Math.min(i + 1, steps.length - 1));
  };

  const goBack = () => setStepIdx((i) => Math.max(i - 1, 0));

  const searchKommo = useCallback(async (q: string) => {
    const clean = q.trim();
    if (!clean) {
      setKommoResults([]);
      return;
    }
    setKommoSearching(true);
    try {
      const res = await fetch("/api/kommo/search-leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: clean }),
      });
      const data = await res.json();
      setKommoResults(data.results || []);
    } catch {
      setKommoResults([]);
    } finally {
      setKommoSearching(false);
    }
  }, []);

  // Dès l'arrivée sur l'étape, pré-remplit la recherche avec le téléphone
  // (déjà saisi juste avant) ou le nom, et lance la recherche tout de suite
  // — l'employée n'a le plus souvent qu'à cliquer sur le bon résultat.
  useEffect(() => {
    if (step !== "kommo_lien" || answers.kommo_lead_id) return;
    const seed = (answers.telephone || answers.nom || "").trim();
    if (!seed) return;
    setKommoQuery(seed);
    searchKommo(seed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  const handleDeleteDuplicate = async (id: string) => {
    // id vide = le dossier en cours n'a pas encore été créé (étape du
    // téléphone) : il n'y a rien à supprimer.
    if (!id || !onDeleteClient) return;
    const deleted = await onDeleteClient(id);
    if (deleted === false) return;
    setDupMatches([]);
    if (id === clientId) reset();
  };

  const toggleInfoManquante = (opt: string) => {
    const has = (answers.infos_manquantes || []).includes(opt);
    patch({
      infos_manquantes: has
        ? (answers.infos_manquantes || []).filter((o) => o !== opt)
        : [...(answers.infos_manquantes || []), opt],
    });
  };

  const addCustomInfo = async () => {
    const clean = newInfoLabel.trim();
    if (!clean) return;
    if (!infoOptions.includes(clean)) {
      const { error } = await supabase.from("infos_manquantes_options").insert({ label: clean });
      if (error) {
        toast("Impossible d'ajouter cette option.");
        return;
      }
      setInfoOptions((prev) => [...prev, clean]);
    }
    if (!(answers.infos_manquantes || []).includes(clean)) {
      patch({ infos_manquantes: [...(answers.infos_manquantes || []), clean] });
    }
    setNewInfoLabel("");
  };

  const hotelMatch = matchHotel(answers.hotel || "", hotelsRef);
  const hotelHorsHurghada = !!hotelMatch && !hotelMatch.sur_hurghada;

  const addReservation = async (): Promise<string | null> => {
    if (!clientId) return null;
    const {
      data: { user },
    } = await supabase.auth.getUser();
    let creeParNom = "";
    if (user) {
      const { data: prof } = await supabase
        .from("profiles")
        .select("prenom, email")
        .eq("id", user.id)
        .single();
      creeParNom = prof?.prenom || (prof?.email || "").split("@")[0] || "";
    }
    const { data, error } = await supabase
      .from("reservations")
      .insert({
        client_id: clientId,
        transfert_inclus: !hotelHorsHurghada,
        cree_par_id: user?.id || null,
        cree_par_nom: creeParNom,
        statut_resa: (answers.statut ?? defaultStatut) === "Client confirmé" ? "Confirmée" : "Brouillon",
      })
      .select()
      .single();
    if (!error && data) {
      setReservations((prev) => [...prev, data as Reservation]);
      return (data as Reservation).id;
    }
    toast("Impossible d'ajouter l'activité.");
    return null;
  };

  // Le pas-à-pas "Activités" (AddActivityWizard) enchaîne beaucoup de patchs
  // rapides sur la même réservation (prix, participants, options…) puis
  // passe à l'étape suivante en quelques centaines de ms. Un simple
  // update() par patch, sans retry, laissait un échec réseau ponctuel
  // disparaître silencieusement (l'état local optimiste continuait
  // d'afficher le prix saisi, mais la base gardait 0€) — même mécanisme
  // d'accumulation + retry avec backoff que reservationPendingPatch dans
  // ClientDetail.tsx (le "+" sur une fiche existante), pour que le champ le
  // plus récent soit toujours celui qui finit par être écrit, et qu'aucun
  // ne soit perdu si une requête échoue.
  const reservationPendingPatch = useRef<Record<string, Partial<Reservation>>>({});
  const reservationRetryTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const reservationErrorToastShown = useRef<Record<string, boolean>>({});

  const flushReservation = useCallback(
    async (id: string, attempt = 0) => {
      const patch = reservationPendingPatch.current[id];
      if (!patch || Object.keys(patch).length === 0) return;
      const { error } = await supabase.from("reservations").update(patch).eq("id", id);
      if (!error) {
        const current = reservationPendingPatch.current[id];
        if (current) {
          Object.keys(patch).forEach((k) => delete (current as Record<string, unknown>)[k]);
        }
        reservationErrorToastShown.current[id] = false;
        return;
      }
      if (!reservationErrorToastShown.current[id]) {
        toast("Échec de l'enregistrement — nouvelle tentative en cours…");
        reservationErrorToastShown.current[id] = true;
      }
      if (attempt === 0) {
        await supabase.auth.refreshSession();
      }
      const delay = Math.min(2000 * 2 ** attempt, 15000);
      if (reservationRetryTimers.current[id]) clearTimeout(reservationRetryTimers.current[id]);
      reservationRetryTimers.current[id] = setTimeout(() => flushReservation(id, attempt + 1), delay);
    },
    [supabase, toast]
  );

  const updateReservation = (id: string, resaPatch: Partial<Reservation>) => {
    setReservations((prev) => prev.map((r) => (r.id === id ? { ...r, ...resaPatch } : r)));
    reservationPendingPatch.current[id] = { ...reservationPendingPatch.current[id], ...resaPatch };
    if (reservationRetryTimers.current[id]) clearTimeout(reservationRetryTimers.current[id]);
    flushReservation(id);
  };

  const deleteReservation = async (id: string) => {
    const ok = await confirm({
      title: "Retirer cette activité ?",
      message: "Ses options et son lien éventuel au solde seront aussi retirés. Cette action est irréversible.",
      confirmLabel: "Retirer",
      danger: true,
    });
    if (!ok) return;
    setReservations((prev) => prev.filter((r) => r.id !== id));
    setResaOptions((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setResaTarifs((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    const { error } = await supabase.from("reservations").delete().eq("id", id);
    if (error) toast("Échec de la suppression.");
  };

  const addResaOption = async (
    resaId: string,
    seed?: { nom: string; prix: number; quantite?: number; prix_compte_ailleurs?: boolean; verrouille?: boolean }
  ) => {
    const { data, error } = await supabase
      .from("reservation_options")
      .insert({
        reservation_id: resaId,
        nom: seed?.nom || "Guide francophone",
        prix: seed?.prix || 0,
        ...(seed?.quantite ? { quantite: seed.quantite } : {}),
        ...(seed?.prix_compte_ailleurs ? { prix_compte_ailleurs: true } : {}),
        ...(seed?.verrouille ? { verrouille: true } : {}),
      })
      .select()
      .single();
    if (!error && data) {
      setResaOptions((prev) => ({
        ...prev,
        [resaId]: [...(prev[resaId] || []), data as ReservationOption],
      }));
    } else {
      toast("Impossible d'ajouter l'option.");
    }
  };

  const updateResaOption = async (resaId: string, optId: string, optPatch: Partial<ReservationOption>) => {
    setResaOptions((prev) => ({
      ...prev,
      [resaId]: (prev[resaId] || []).map((o) => (o.id === optId ? { ...o, ...optPatch } : o)),
    }));
    const { error } = await supabase.from("reservation_options").update(optPatch).eq("id", optId);
    if (error) toast("Échec de l'enregistrement.");
  };

  const deleteResaOption = async (resaId: string, optId: string) => {
    setResaOptions((prev) => ({
      ...prev,
      [resaId]: (prev[resaId] || []).filter((o) => o.id !== optId),
    }));
    const { error } = await supabase.from("reservation_options").delete().eq("id", optId);
    if (error) toast("Échec de la suppression.");
  };

  const addResaTarif = async (resaId: string, seed?: { label: string; pu: number }) => {
    const { data, error } = await supabase
      .from("reservation_tarifs")
      .insert({ reservation_id: resaId, label: seed?.label || "", pu: seed?.pu || 0, quantite: 0 })
      .select()
      .single();
    if (!error && data) {
      setResaTarifs((prev) => ({
        ...prev,
        [resaId]: [...(prev[resaId] || []), data as ReservationTarif],
      }));
    } else {
      toast("Impossible d'ajouter ce tarif.");
    }
  };

  const updateResaTarif = async (resaId: string, tarifId: string, tarifPatch: Partial<ReservationTarif>) => {
    setResaTarifs((prev) => ({
      ...prev,
      [resaId]: (prev[resaId] || []).map((t) => (t.id === tarifId ? { ...t, ...tarifPatch } : t)),
    }));
    const { error } = await supabase.from("reservation_tarifs").update(tarifPatch).eq("id", tarifId);
    if (error) toast("Échec de l'enregistrement.");
  };

  const deleteResaTarif = async (resaId: string, tarifId: string) => {
    setResaTarifs((prev) => ({
      ...prev,
      [resaId]: (prev[resaId] || []).filter((t) => t.id !== tarifId),
    }));
    const { error } = await supabase.from("reservation_tarifs").delete().eq("id", tarifId);
    if (error) toast("Échec de la suppression.");
  };

  return (
    <>
      <button
        onClick={() => {
          reset();
          setOpen(true);
        }}
        className="whitespace-nowrap rounded-[6px] bg-[#171717] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90"
      >
        + Nouveau client
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div
            className={`w-full max-h-[90vh] overflow-y-auto rounded-[6px] border border-[#eaeaea] bg-white p-6 ${
              WIDE_STEPS.includes(step) ? "max-w-2xl" : "max-w-md"
            }`}
          >
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="font-heading text-lg font-semibold text-[#171717]">
                  {step === "done"
                    ? "Dossier créé"
                    : defaultStatut === "Prospect"
                      ? "Nouveau prospect"
                      : "Nouveau client"}
                </h2>
                {step !== "nom" && step !== "done" && (
                  <p className="mt-0.5 text-xs text-[#666666]">
                    {sectionLabel(step)} — étape {stepIdx + 1}/{steps.length - 1}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  // Un dossier fermé avant la fin de l'étape Séjour, mais
                  // déjà marqué "Client confirmé" à l'étape 2, ne doit
                  // jamais rester enregistré tel quel : sans hôtel/dates/
                  // voyageurs, c'est un dossier cassé qui pollue les listes
                  // de clients confirmés (vécu sur Julie WYPYCH : 0 adulte,
                  // pas d'hôtel, pas de dates, mais bien "Client confirmé"
                  // — demande de Mélanie, 2026-12-13). On le repasse en
                  // Prospect plutôt que de bloquer la fermeture — l'employée
                  // garde la main pour le compléter plus tard sans que
                  // personne ne pense à tort qu'il est prêt.
                  if (
                    clientId &&
                    (answers.statut ?? defaultStatut) === "Client confirmé" &&
                    (!answers.adultes || !answers.hotel?.trim() || !answers.date_debut || !answers.date_fin)
                  ) {
                    onUpdateClient(clientId, { statut: "Prospect" });
                    toast("Dossier incomplet (hôtel/dates/voyageurs manquants) — repassé en Prospect.");
                  }
                  reset();
                }}
                className="text-[#666666] hover:text-[#171717]"
              >
                ✕
              </button>
            </div>

            {step !== "nom" && step !== "done" && (
              <div className="mb-4 h-1 w-full overflow-hidden rounded-full bg-[#fafafa]">
                <div
                  className="h-full rounded-full bg-[#C9973E] transition-all"
                  style={{ width: `${(stepIdx / (steps.length - 1)) * 100}%` }}
                />
              </div>
            )}

            <div>
              {carteReprise && step === "nom" && (
                <div className="mb-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                  <span className="font-medium">Carte prospect reprise.</span> « {carteReprise.nom} »
                  suivait déjà cette personne
                  {carteReprise.kommo_lead_id ? ` (lead Kommo ${carteReprise.kommo_lead_id})` : ""} :
                  ce dossier garde sa conversation, son résumé et son historique. Vérifie le nom
                  ci-dessous.
                </div>
              )}
              {step === "nom" && (
                <Field label="Nom du client">
                  <input
                    autoFocus
                    required
                    value={nomDraft}
                    onChange={(e) => setNomDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        goNext();
                      }
                    }}
                    className="input"
                  />
                </Field>
              )}

              {step === "statut" && (
                <Field label="Statut">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => patch({ statut: "Prospect" })}
                      className={`flex-1 rounded-[6px] border px-3 py-1.5 text-sm font-medium ${
                        (answers.statut ?? defaultStatut) === "Prospect"
                          ? "border-[#171717] bg-[#171717] text-white"
                          : "border-[#eaeaea] text-[#666666]"
                      }`}
                    >
                      Prospect
                    </button>
                    <button
                      type="button"
                      onClick={() => patch({ statut: "Client confirmé" })}
                      className={`flex-1 rounded-[6px] border px-3 py-1.5 text-sm font-medium ${
                        (answers.statut ?? defaultStatut) === "Client confirmé"
                          ? "border-[#171717] bg-[#171717] text-white"
                          : "border-[#eaeaea] text-[#666666]"
                      }`}
                    >
                      Client confirmé
                    </button>
                  </div>
                </Field>
              )}

              {step === "canal" && (
                <Field label="Contact via">
                  <select
                    autoFocus
                    value={answers.canal}
                    onChange={(e) => {
                      const canal = e.target.value;
                      // Idem que dans la fiche (ContactStep) : si on revient
                      // en arrière et qu'on choisit pour le canal principal
                      // la même valeur que le second canal déjà saisi, ce
                      // dernier n'a plus de sens — on le retire.
                      if (canal === answers.canal_secondaire) {
                        patch({ canal, canal_secondaire: "", canal_secondaire_autre: "", pseudo_contact_secondaire: "" });
                      } else {
                        patch({ canal });
                      }
                    }}
                    className="input"
                  >
                    {CANAUX.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </Field>
              )}

              {step === "canal_autre" && (
                <Field label="Préciser le canal">
                  <input
                    autoFocus
                    value={answers.canal_autre || ""}
                    onChange={(e) => patch({ canal_autre: e.target.value })}
                    className="input"
                  />
                </Field>
              )}

              {step === "pseudo" && (
                <>
                  <Field label={`Pseudo ${answers.canal}`}>
                    <input
                      autoFocus
                      value={answers.pseudo_contact || ""}
                      onChange={(e) => patch({ pseudo_contact: e.target.value })}
                      className="input"
                    />
                  </Field>
                  <Field label="Deuxième pseudo (optionnel)">
                    <input
                      value={answers.pseudo_contact_2 || ""}
                      onChange={(e) => patch({ pseudo_contact_2: e.target.value })}
                      className="input"
                    />
                  </Field>
                </>
              )}

              {step === "canal_secondaire" && (
                <Field label="Second canal (optionnel)">
                  {answers.canal_secondaire ? (
                    <div className="space-y-2">
                      <div className="flex items-center gap-2">
                        <select
                          autoFocus
                          value={answers.canal_secondaire}
                          onChange={(e) => patch({ canal_secondaire: e.target.value })}
                          className="input flex-1"
                        >
                          {CANAUX.filter((c) => c !== answers.canal).map((c) => (
                            <option key={c}>{c}</option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            patch({
                              canal_secondaire: "",
                              canal_secondaire_autre: "",
                              pseudo_contact_secondaire: "",
                            })
                          }
                          className="text-xs text-red-600 hover:underline"
                        >
                          Retirer
                        </button>
                      </div>
                      {answers.canal_secondaire === "Autre" && (
                        <input
                          value={answers.canal_secondaire_autre || ""}
                          onChange={(e) => patch({ canal_secondaire_autre: e.target.value })}
                          placeholder="Préciser le canal"
                          className="input"
                        />
                      )}
                      {(answers.canal_secondaire === "Instagram" || answers.canal_secondaire === "TikTok") && (
                        <input
                          value={answers.pseudo_contact_secondaire || ""}
                          onChange={(e) => patch({ pseudo_contact_secondaire: e.target.value })}
                          placeholder={`Pseudo ${answers.canal_secondaire}`}
                          className="input"
                        />
                      )}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        patch({ canal_secondaire: CANAUX.find((c) => c !== answers.canal) || CANAUX[0] })
                      }
                      className="text-sm text-[#171717] hover:underline"
                    >
                      + Ajouter un second canal
                    </button>
                  )}
                </Field>
              )}

              {step === "relation" && (
                <Field label="Relation grâce à">
                  <select
                    autoFocus
                    value={answers.relation_grace_a || ""}
                    onChange={(e) => patch({ relation_grace_a: e.target.value })}
                    className="input"
                  >
                    {/* Pas de valeur par défaut présélectionnée (voir
                        EMPTY_CLIENT dans types.ts) — sans ce "— Choisir —",
                        le <select> natif affiche silencieusement la première
                        option de la liste comme si elle était choisie. */}
                    <option value="">— Choisir —</option>
                    {RELATIONS.map((r) => (
                      <option key={r}>{r}</option>
                    ))}
                  </select>
                </Field>
              )}

              {step === "relation_autre" && (
                <Field label="Préciser la relation">
                  <input
                    autoFocus
                    value={answers.relation_autre || ""}
                    onChange={(e) => patch({ relation_autre: e.target.value })}
                    className="input"
                  />
                </Field>
              )}

              {step === "telephone" && (
                <>
                  <Field label="Téléphone / WhatsApp (obligatoire)">
                    <input
                      autoFocus
                      value={answers.telephone || ""}
                      onChange={(e) => patch({ telephone: e.target.value })}
                      className="input"
                    />
                  </Field>
                  {!clientId && (
                    <p className="-mt-1 mb-2 text-xs text-[#666666]">
                      C&apos;est par le numéro qu&apos;on retrouve la conversation déjà ouverte. Si
                      une carte prospect existe, elle devient ce dossier — pas besoin d&apos;en
                      créer un autre.
                    </p>
                  )}
                  <Field label="Deuxième numéro (optionnel)">
                    <input
                      value={answers.telephone_2 || ""}
                      onChange={(e) => patch({ telephone_2: e.target.value })}
                      className="input"
                    />
                  </Field>
                </>
              )}

              {step === "kommo_lien" && (
                <div>
                  <Field label="Relier à la conversation Kommo *">
                    <div className="flex gap-2">
                      <input
                        autoFocus
                        value={kommoQuery}
                        onChange={(e) => setKommoQuery(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") searchKommo(kommoQuery);
                        }}
                        placeholder="Nom, téléphone…"
                        className="input"
                      />
                      <button
                        type="button"
                        onClick={() => searchKommo(kommoQuery)}
                        disabled={kommoSearching}
                        className="whitespace-nowrap rounded-[6px] border border-[#eaeaea] px-3 py-1.5 text-sm font-medium text-[#171717] hover:bg-[#fafafa] disabled:opacity-50"
                      >
                        {kommoSearching ? "…" : "Rechercher"}
                      </button>
                    </div>
                  </Field>
                  {answers.kommo_lead_id ? (
                    <div className="mt-2 flex items-center justify-between rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm">
                      <span className="text-emerald-700">
                        ✓ Relié{kommoLinkedName ? ` à « ${kommoLinkedName} »` : ""}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          patch({ kommo_lead_id: null });
                          setKommoLinkedName("");
                        }}
                        className="text-xs text-neutral-500 hover:underline"
                      >
                        Changer
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="mt-2 max-h-48 divide-y divide-[#eaeaea] overflow-y-auto rounded-md border border-[#eaeaea]">
                        {kommoResults.length === 0 && !kommoSearching && (
                          <p className="p-3 text-xs text-neutral-400">
                            Aucun résultat — vérifie l&apos;orthographe ou le numéro.
                          </p>
                        )}
                        {kommoResults.map((r) => (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() => {
                              patch({ kommo_lead_id: r.id });
                              setKommoLinkedName(r.contactName || r.name);
                            }}
                            className="block w-full px-3 py-2 text-left text-sm hover:bg-[#fafafa]"
                          >
                            <span className="font-medium text-[#171717]">
                              {r.contactName || r.name}
                            </span>
                            {r.contactPhone && (
                              <span className="ml-2 text-xs text-neutral-500">{r.contactPhone}</span>
                            )}
                          </button>
                        ))}
                      </div>
                      <p className="mt-2 text-xs text-[#666666]">
                        Obligatoire pour tout dossier ne venant pas d&apos;un email — pour créer sans
                        lien Kommo, reviens à l&apos;étape précédente et choisis le canal
                        &quot;Email&quot;.
                      </p>
                    </>
                  )}
                </div>
              )}

              {step === "email" && (
                <>
                  <Field label="Email">
                    <input
                      autoFocus
                      type="email"
                      value={answers.email || ""}
                      onChange={(e) => patch({ email: e.target.value })}
                      className="input"
                    />
                    <p className="mt-1 text-xs text-[#666666]">
                      Recommandé pour un dossier &quot;Client confirmé&quot; (pas bloquant).
                    </p>
                  </Field>
                  <Field label="Deuxième email (optionnel)">
                    <input
                      type="email"
                      value={answers.email_2 || ""}
                      onChange={(e) => patch({ email_2: e.target.value })}
                      className="input"
                    />
                  </Field>
                </>
              )}

              {step === "passeport" && (
                <PassportPhotosUpload
                  paths={answers.passeport_photos || []}
                  onChange={(passeport_photos) => patch({ passeport_photos })}
                />
              )}

              {step === "infos_manquantes" && (
                <div>
                  <span className="mb-1 block text-sm font-medium text-neutral-700">
                    Infos manquantes
                  </span>
                  <div className="rounded-md border border-neutral-300 bg-white p-2">
                    <div className="max-h-48 space-y-0.5 overflow-y-auto">
                      {infoOptions.map((opt) => (
                        <label
                          key={opt}
                          className="flex items-center gap-2 rounded px-2 py-1 text-sm hover:bg-[#fafafa]"
                        >
                          <input
                            type="checkbox"
                            checked={(answers.infos_manquantes || []).includes(opt)}
                            onChange={() => toggleInfoManquante(opt)}
                          />
                          {opt}
                        </label>
                      ))}
                    </div>
                    <div className="mt-2 flex gap-1 border-t border-neutral-100 pt-2">
                      <input
                        value={newInfoLabel}
                        onChange={(e) => setNewInfoLabel(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            addCustomInfo();
                          }
                        }}
                        placeholder="+ Nouvelle option"
                        className="input flex-1 text-sm"
                      />
                      <button
                        type="button"
                        onClick={addCustomInfo}
                        className="rounded-md bg-[#C9973E] px-2 text-sm text-white"
                      >
                        +
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {step === "date_debut" && (
                <Field label="Date début séjour">
                  <input
                    autoFocus
                    type="date"
                    value={answers.date_debut ?? ""}
                    onChange={(e) => patch({ date_debut: e.target.value || null })}
                    className="input"
                  />
                </Field>
              )}

              {step === "date_fin" && (
                <Field label="Date fin séjour">
                  <input
                    autoFocus
                    type="date"
                    value={answers.date_fin ?? ""}
                    onChange={(e) => patch({ date_fin: e.target.value || null })}
                    className="input"
                  />
                </Field>
              )}

              {step === "hotel" && clientId && (
                <HebergementSection
                  client={{ ...answers, id: clientId } as Client}
                  onChange={patch}
                  hotelsRef={hotelsRef}
                  taxesRef={taxesRef}
                  onAddHotelRef={addHotelRef}
                />
              )}

              {step === "adultes" && (
                <Field label="Adultes">
                  <input
                    autoFocus
                    type="number"
                    min={0}
                    value={answers.adultes ?? 0}
                    onChange={(e) => patch({ adultes: Number(e.target.value) })}
                    className="input"
                  />
                </Field>
              )}

              {step === "enfants" && (
                <Field label="Enfants">
                  <input
                    autoFocus
                    type="number"
                    min={0}
                    value={answers.enfants ?? 0}
                    onChange={(e) => patch({ enfants: Number(e.target.value) })}
                    className="input"
                  />
                </Field>
              )}

              {step === "ages_enfants" && (
                <Field label="Âge des enfants (3 à 10 ans)">
                  <AgeChips
                    ages={fillAges(answers.ages_enfants, answers.enfants ?? 0, 3)}
                    min={3}
                    max={10}
                    onChange={(ages) => patch({ enfants: ages.length, ages_enfants: ages.join(", ") })}
                  />
                </Field>
              )}

              {step === "bebes" && (
                <Field label="Bébés">
                  <input
                    autoFocus
                    type="number"
                    min={0}
                    value={answers.bebes ?? 0}
                    onChange={(e) => patch({ bebes: Number(e.target.value) })}
                    className="input max-w-[140px]"
                  />
                </Field>
              )}

              {step === "ages_bebes" && (
                <Field label="Âge des bébés">
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center gap-1 text-xs">
                      {(["ans", "mois"] as const).map((u) => (
                        <button
                          key={u}
                          type="button"
                          onClick={() =>
                            u !== answers.ages_bebes_unite &&
                            patch({ ages_bebes_unite: u, ages_bebes: "" })
                          }
                          className={`rounded-full px-2 py-0.5 ${
                            (answers.ages_bebes_unite || "ans") === u
                              ? "bg-[#171717] text-white"
                              : "border border-neutral-200 text-neutral-500 hover:border-neutral-400"
                          }`}
                        >
                          {u}
                        </button>
                      ))}
                    </div>
                    <AgeChips
                      ages={fillAges(answers.ages_bebes, answers.bebes ?? 0, 0)}
                      min={0}
                      max={answers.ages_bebes_unite === "mois" ? 35 : 3}
                      unit={answers.ages_bebes_unite || "ans"}
                      onChange={(ages) => patch({ bebes: ages.length, ages_bebes: ages.join(", ") })}
                    />
                  </div>
                </Field>
              )}

              {step === "ados" && (
                <div>
                  <label className="flex items-center gap-2 text-sm text-neutral-700">
                    <input
                      type="checkbox"
                      checked={answers.ados_presents || false}
                      onChange={(e) => patch({ ados_presents: e.target.checked })}
                    />
                    Ados de moins de 16 ans présents parmi les adultes
                  </label>
                  {answers.ados_presents && (
                    <div className="mt-2">
                      <Field label="Âge des ados">
                        <AgeChips
                          ages={
                            parseAges(answers.ages_ados || "").length
                              ? parseAges(answers.ages_ados || "")
                              : [11]
                          }
                          min={11}
                          max={17}
                          onChange={(ages) => patch({ ages_ados: ages.join(", ") })}
                        />
                      </Field>
                    </div>
                  )}
                </div>
              )}

              {step === "activites" && clientId && (
                <ActivitesStep
                  client={{ ...answers, id: clientId } as Client}
                  onChange={patch}
                  reservations={reservations}
                  resaOptions={resaOptions}
                  resaTarifs={resaTarifs}
                  onAddReservation={addReservation}
                  onUpdateReservation={updateReservation}
                  onDeleteReservation={deleteReservation}
                  onAddOption={addResaOption}
                  onUpdateOption={updateResaOption}
                  onDeleteOption={deleteResaOption}
                  onAddTarif={addResaTarif}
                  onUpdateTarif={updateResaTarif}
                  onDeleteTarif={deleteResaTarif}
                  catalogue={catalogue}
                  catalogueTarifs={catalogueTarifs}
                  transfertTarifs={transfertTarifs}
                  catalogueOptions={catalogueOptions}
                  packs={packs}
                  canSeeMargins={false}
                  hotelHorsHurghada={hotelHorsHurghada}
                  hotelVille={hotelMatch?.ville}
                  hotelsRef={hotelsRef}
                  taxesRef={taxesRef}
                  coutsMap={{}}
                  onUpdateCoutReel={() => {}}
                  onBusEscalation={handleBusEscalation}
                  busEscalations={[]}
                  onJourEscalation={handleJourEscalation}
                  onAssouanVerification={handleAssouanVerification}
                  assouanVerifications={[]}
                  onSuggestAcompte={
                    answers.acompte_valide ? undefined : (montant) => patch({ acompte_montant: montant })
                  }
                />
              )}

              {step === "paiements" && clientId && (
                <PaiementsStep
                  client={{ ...answers, id: clientId } as Client}
                  onChange={patch}
                  reservations={reservations}
                  resaOptions={resaOptions}
                  resaTarifs={resaTarifs}
                  onUpdateReservation={updateReservation}
                  // Rien n'est encore figé pendant la création du dossier —
                  // le verrou "Type de paiement" (réservé à la Direction une
                  // fois le dossier établi) ne doit pas gêner la première
                  // saisie si l'employée change d'avis avant de valider.
                  isDirection
                  onAcompteAlerte={handleAcompteAlerte}
                />
              )}

              {step === "done" && (
                <div className="text-center">
                  <p className="text-sm text-[#171717]">
                    Le dossier de <strong>{answers.nom}</strong> est créé et enregistré.
                  </p>
                  <p className="mt-2 text-xs text-[#666666]">
                    Le suivi (au revoir, avis, relances…) se complète ensuite, à ton rythme, depuis
                    le dossier.
                  </p>
                </div>
              )}

              <div className="mt-5 flex gap-2">
                {step !== "nom" && step !== "done" && (
                  <button
                    type="button"
                    onClick={goBack}
                    className="rounded-[6px] border border-[#eaeaea] px-3 py-2 text-sm font-medium text-[#666666] hover:bg-[#fafafa]"
                  >
                    Précédent
                  </button>
                )}
                {step === "done" ? (
                  <button
                    type="button"
                    onClick={reset}
                    className="flex-1 rounded-[6px] bg-[#171717] px-3 py-2 text-sm font-medium text-white hover:opacity-90"
                  >
                    Terminé
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={goNext}
                    // Le téléphone est obligatoire : sans lui, impossible de
                    // reconnaître une carte prospect déjà ouverte.
                    disabled={
                      creating ||
                      (step === "nom" && !nomDraft.trim()) ||
                      (step === "telephone" && !clientId && !(answers.telephone || "").trim())
                    }
                    className="flex-1 rounded-[6px] bg-[#171717] px-3 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
                  >
                    {creating ? "Création…" : "Suivant"}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* `clientId` n'est plus requis : à l'étape du téléphone, la fiche
          n'existe pas encore et c'est justement là qu'il faut montrer le
          dossier confirmé déjà ouvert plutôt que d'en créer un second. */}
      {open && dupMatches.length > 0 && (
        <DuplicateClientModal
          current={{ ...answers, id: clientId ?? "" } as Client}
          matches={dupMatches}
          onOpenClient={(id) => {
            reset();
            onOpenClient?.(id);
          }}
          onDeleteClient={handleDeleteDuplicate}
          onKeepBoth={() => setDupMatches([])}
          onReprendreProspect={
            onFusionner && clientId
              ? async (prospectId) => {
                  await onFusionner(clientId, prospectId);
                  setDupMatches([]);
                }
              : undefined
          }
        />
      )}
    </>
  );
}
