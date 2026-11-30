"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  CatalogueItem,
  CatalogueJour,
  CatalogueOption,
  CatalogueTransfertTarif,
  Client,
  EMPTY_CLIENT,
  HotelReference,
  Reservation,
  ReservationOption,
  TransfertTaxe,
} from "@/lib/types";
import { matchHotel, matchTransfertTaxe } from "@/lib/hotelHelp";
import { generateClientDocument } from "@/lib/generateClientDocument";
import { creneauxDisponiblesPour, groupeExtraCounts, normalizeJoursDisponibles } from "@/lib/resa";
import { CHAMP_SITE_VISITE_CAIRE, SITES_CAIRE } from "@/lib/constants";
import { deaccent } from "@/lib/deaccent";
import { DuplicateMatch, findDuplicateClients } from "@/lib/duplicates";
import DuplicateClientModal from "@/components/DuplicateClientModal";
import { useToast } from "@/components/ToastProvider";
import {
  buildRedactionText,
  buildRedactionTextDetaille,
  datesInRange,
  eurosVirgule,
  excluTaxeTransfertHurghada,
  extractAges,
  fmtDDMonth,
  GroupeLigne,
  Ligne,
  LigneOption,
  ligneTotal,
  lignesTriees,
  moisLabelFromDates,
  nextLigneId,
  parseDureeJours,
  repartirAgesEnfants,
  RepartitionLigne,
  suggererDateLigne,
  TransfertVehiculeLigne,
  VehiculeLigne,
} from "@/lib/generatorProgram";

// Même règle que AddActivityWizard : une activité de demi-journée
// (excursion à la carte, coucher de soleil...) doit préciser le créneau
// (matin/après-midi/coucher de soleil) — sinon rien n'empêche de la
// réserver deux fois le même jour sans que personne ne le voie.
const CRENEAU_REQUIS = "Créneau (matin / après-midi / coucher de soleil)";

// Cas catalogue unique : ni un prix par personne, ni un forfait de base +
// suppléments — le client choisit combien de quads et combien de buggies
// il veut, chacun à son propre prix unitaire (25€/110€, donné par
// Mélanie le 2026-09-14, absent du catalogue car aucun champ ne modélise
// "plusieurs types de véhicules à l'unité"). Détecté par son nom exact
// faute d'un marqueur générique sur la fiche catalogue.
const NOM_MIX_QUAD_BUGGY = "Safari Mix Quad/Buggy";
const PRIX_QUAD = 25;
const PRIX_BUGGY = 110;

// Brouillon persistant : l'employée peut changer d'onglet ou de page sans
// perdre le programme en cours — demandé par Mélanie le 2026-09-13 après
// avoir perdu un devis en quittant l'écran par erreur. Volontairement
// propre au navigateur (pas de table Supabase) : c'est un brouillon de
// travail, pas un document à partager entre postes.
const DRAFT_KEY = "redactionProgramme:draft";
type Draft = {
  clientId: string;
  dateDebut: string;
  dateFin: string;
  adultes: number;
  enfants: number;
  agesEnfants: string;
  hotel: string;
  lignes: Ligne[];
};

// Onglet "Rédaction d'un programme" — flux manuel demandé par Mélanie le
// 2026-09-13, en complément de la Génération auto (GeneratorView) : recherche
// du lead, confirmation des dates/du nombre de personnes déjà connues,
// recherche libre dans le catalogue activité par activité, calcul du prix
// (par personne — ou par tranche d'âge quand le catalogue distingue un prix
// enfant/bébé —, de la taxe de transfert, des options et du total au fil de
// l'eau. Ne devine rien qui ne soit pas vérifiable : contrairement à
// suggererProgramme (génération auto complète), aucune activité n'est
// ajoutée toute seule, seule la date proposée pour une activité déjà
// choisie par l'employée respecte automatiquement ses jours de
// disponibilité catalogue.
export default function RedactionProgramView({
  catalogue,
  clients,
  catalogueOptions,
  catalogueJours,
  transfertTarifs,
  onCreateClient,
  onDeleteClient,
  onOpenClient,
}: {
  catalogue: CatalogueItem[];
  clients: Client[];
  catalogueOptions: Record<string, CatalogueOption[]>;
  // Déroulé "Jour 1 / Jour 2..." des activités sur plusieurs jours (Louxor
  // Montgolfière, croisières...) — nécessaire pour le mode "Programme
  // détaillé" (buildRedactionTextDetaille). Optionnel pour ne pas casser un
  // appelant qui ne l'aurait pas encore branché (retombe sur le déroulé
  // d'un seul jour, CatalogueItem.programme, pour les activités multi-jours
  // dans ce cas).
  catalogueJours?: Record<string, CatalogueJour[]>;
  transfertTarifs: Record<string, CatalogueTransfertTarif[]>;
  // Jusqu'ici impossible de rédiger un programme pour un lead qui
  // n'existait pas encore dans le CRM — il fallait d'abord aller le créer
  // ailleurs (Prospects/"+ Nouveau client") avant de pouvoir revenir ici
  // (demande de Mélanie, 2026-10-20). Optionnel pour ne pas casser un
  // appelant qui ne l'aurait pas encore branché.
  onCreateClient?: (quick: {
    nom: string;
    telephone: string;
    canal: string;
    statut?: "Prospect" | "Client confirmé";
  }) => Promise<Client | null>;
  // Pour prévenir d'un doublon juste après "+ Créer comme nouveau lead" —
  // ce chemin de création passait jusqu'ici à côté de la détection de
  // doublon branchée partout ailleurs (QuickAddClient), ce qui a entraîné
  // plusieurs fiches en double créées en plein milieu de la rédaction d'un
  // programme (constaté le 2026-10-24).
  onDeleteClient?: (id: string) => Promise<boolean>;
  onOpenClient?: (id: string) => void;
}) {
  const supabase = createClient();
  const toast = useToast();

  const loadDraft = (): Draft | null => {
    if (typeof window === "undefined") return null;
    try {
      const raw = window.localStorage.getItem(DRAFT_KEY);
      return raw ? (JSON.parse(raw) as Draft) : null;
    } catch {
      return null;
    }
  };
  const draftInitial = loadDraft();

  const [clientId, setClientId] = useState(draftInitial?.clientId || "");
  const [clientQuery, setClientQuery] = useState("");
  const [clientFocused, setClientFocused] = useState(false);
  const [creatingLead, setCreatingLead] = useState(false);
  const [dupCreated, setDupCreated] = useState<Client | null>(null);
  const [dupMatches, setDupMatches] = useState<DuplicateMatch[]>([]);
  // Devis généré sans créer de lead permanent (demande de Mélanie,
  // 2026-10-20) — un dossier est créé en coulisses juste le temps de
  // générer le PDF (réutilise la logique déjà fiable de
  // champsReservationPourLigne/generateClientDocument), puis supprimé
  // aussitôt : rien ne reste dans le CRM.
  const [devisModalOpen, setDevisModalOpen] = useState(false);
  const [devisNom, setDevisNom] = useState("");
  const [devisWhatsapp, setDevisWhatsapp] = useState("");
  const [devisEmail, setDevisEmail] = useState("");
  const [devisHotel, setDevisHotel] = useState("");
  const [devisDateDebut, setDevisDateDebut] = useState("");
  const [devisDateFin, setDevisDateFin] = useState("");
  const [devisGenerating, setDevisGenerating] = useState(false);

  const [dateDebut, setDateDebut] = useState(draftInitial?.dateDebut || "");
  const [dateFin, setDateFin] = useState(draftInitial?.dateFin || "");
  const [adultes, setAdultes] = useState(draftInitial?.adultes ?? 2);
  const [enfants, setEnfants] = useState(draftInitial?.enfants ?? 0);
  const [agesEnfants, setAgesEnfants] = useState(draftInitial?.agesEnfants || "");
  const [hotel, setHotel] = useState(draftInitial?.hotel || "");

  const [activiteQuery, setActiviteQuery] = useState("");
  const [lignes, setLignes] = useState<Ligne[]>(draftInitial?.lignes || []);
  // Chaque activité repliée par défaut — seul le nom, la date et le total
  // restent visibles tant qu'on ne clique pas dessus, pour ne pas noyer
  // l'employée sous tous les détails d'un programme à plusieurs activités.
  // Une activité qu'on vient d'ajouter s'ouvre automatiquement (cf.
  // addLigne/addTaxeSeule) : c'est le moment où elle a le plus besoin d'être
  // vérifiée/ajustée.
  const [lignesOuvertes, setLignesOuvertes] = useState<Set<string>>(new Set());
  const toggleLigneOuverte = (id: string) => {
    setLignesOuvertes((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const [mixQuadBuggyItem, setMixQuadBuggyItem] = useState<CatalogueItem | null>(null);
  const [nbQuadPopup, setNbQuadPopup] = useState(1);
  const [nbBuggyPopup, setNbBuggyPopup] = useState(0);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [hotels, setHotels] = useState<HotelReference[]>([]);
  const [transfertTaxes, setTransfertTaxes] = useState<TransfertTaxe[]>([]);

  useEffect(() => {
    (async () => {
      const [{ data: h }, { data: t }] = await Promise.all([
        supabase.from("hotels_reference").select("*"),
        supabase.from("transfert_taxes").select("*"),
      ]);
      setHotels((h as HotelReference[]) || []);
      setTransfertTaxes((t as TransfertTaxe[]) || []);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const draft: Draft = { clientId, dateDebut, dateFin, adultes, enfants, agesEnfants, hotel, lignes };
    try {
      window.localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch {
      // stockage indisponible (navigation privée...), tant pis pour la persistance
    }
  }, [clientId, dateDebut, dateFin, adultes, enfants, agesEnfants, hotel, lignes]);

  const clientSelectionne = clients.find((c) => c.id === clientId);
  const nbPersonnes = adultes + enfants;
  const joursSejour = useMemo(() => datesInRange(dateDebut, dateFin), [dateDebut, dateFin]);

  const qClient = deaccent(clientQuery.trim().toLowerCase());
  const clientsFiltres = useMemo(() => {
    if (qClient.length < 2) return [];
    return clients
      .filter(
        (c) => deaccent((c.nom || "").toLowerCase()).includes(qClient) || (c.telephone || "").includes(qClient)
      )
      .slice(0, 8);
  }, [clients, qClient]);

  // Zone de l'hôtel puis taxe de transfert correspondante — même logique que
  // la Génération auto (GeneratorView) : jamais un montant deviné, soit une
  // tranche précise existe, soit rien n'est ajouté automatiquement.
  const villeClient = useMemo(() => matchHotel(hotel, hotels)?.ville || "", [hotel, hotels]);
  const taxeResultat = useMemo(
    () => matchTransfertTaxe(transfertTaxes, villeClient, adultes, enfants),
    [transfertTaxes, villeClient, adultes, enfants]
  );
  const taxeTransfertMontant = taxeResultat.type === "montant" ? taxeResultat.montant : 0;

  // Une activité ajoutée avant que l'hôtel ne soit renseigné (ou avant que
  // la référence hôtels ait fini de charger) recevait une taxe de transfert
  // figée à 0€ pour toujours — rien ne la recalculait ensuite, même une fois
  // l'hôtel tapé. Dès qu'un montant de taxe devient disponible, on rattrape
  // toutes les lignes encore à 0€ (jamais celles déjà à un montant non nul,
  // pour ne pas écraser une correction manuelle volontaire — ex. transfert
  // déjà inclus par ailleurs).
  useEffect(() => {
    if (taxeTransfertMontant <= 0) return;
    setLignes((prev) =>
      prev.map((l) => {
        if (l.estTaxeSeule || l.taxeTransfert !== 0) return l;
        const item = catalogue.find((a) => a.id === l.catalogueItemId);
        // Une activité qui part de Louxor/Le Caire/Assouan/Siwa/Abu Simbel
        // (ou un transfert catalogue à part) reste volontairement à 0€ —
        // la taxe hôtel↔point de rendez-vous côté Hurghada ne la concerne
        // jamais, cf. excluTaxeTransfertHurghada.
        if (item && excluTaxeTransfertHurghada(item)) return l;
        return { ...l, taxeTransfert: taxeTransfertMontant };
      })
    );
  }, [taxeTransfertMontant, catalogue]);

  const creerNouveauLead = async () => {
    const nom = clientQuery.trim();
    if (!nom || !onCreateClient) return;
    setCreatingLead(true);
    try {
      const created = await onCreateClient({ nom, telephone: "", canal: "WhatsApp", statut: "Prospect" });
      if (!created) {
        toast("Impossible de créer ce lead.");
        return;
      }
      selectClient(created);
      const matches = findDuplicateClients({ nom: created.nom }, clients, created.id);
      if (matches.length > 0) {
        setDupCreated(created);
        setDupMatches(matches);
      }
    } finally {
      setCreatingLead(false);
    }
  };

  const selectClient = (c: Client) => {
    setClientId(c.id);
    setClientQuery("");
    setClientFocused(false);
    // Un dossier déjà confirmé porte ses vraies dates/effectifs dans les
    // champs officiels (date_debut, adultes...) — les champs kommo_*_estime
    // ne sont que des estimations tirées de la conversation, à ne préférer
    // que tant qu'aucune valeur confirmée n'existe encore.
    setDateDebut(c.date_debut || c.kommo_sejour_debut_estime || "");
    setDateFin(c.date_fin || c.kommo_sejour_fin_estime || "");
    setAdultes(c.adultes || c.kommo_nb_adultes_estime || 2);
    setEnfants(c.enfants ?? c.kommo_nb_enfants_estime ?? 0);
    setAgesEnfants(c.ages_enfants || c.kommo_ages_enfants_estime || "");
    setHotel(c.hotel || c.kommo_hotel_estime || "");
  };

  const rechercheNette = deaccent(activiteQuery.trim()).toLowerCase();
  const motsRecherche = rechercheNette.split(/\s+/).filter(Boolean);
  const activitesFiltrees = useMemo(() => {
    if (motsRecherche.length === 0) return [];
    return catalogue
      .filter((a) => a.valide)
      .filter((a) => {
        const nomNormalise = deaccent(a.nom).toLowerCase();
        return motsRecherche.every((m) => nomNormalise.includes(m));
      })
      .sort((a, b) => a.nom.localeCompare(b.nom))
      .slice(0, 8);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalogue, rechercheNette]);

  // Construit la répartition par tranche d'âge d'une ligne quand l'activité
  // distingue vraiment un prix enfant/bébé — sinon (activité à prix unique,
  // ou aucun enfant) on garde le calcul simple prixParPersonne × nbPersonnes
  // (repartition reste undefined).
  // Forfait "groupe" catalogue (speedboat privé, yacht...) : le prix n'est
  // jamais par personne, pu_adulte vaut 0 dans ce mode — l'utiliser aurait
  // affiché 0€ ou un faux prix par personne (ex. un forfait 2 pers. à 150€
  // multiplié à tort par le nombre de participants). extra1/extraEnfants
  // sont pré-remplis par groupeExtraCounts (même règle que partout ailleurs
  // dans l'app) mais restent éditables : rien n'empêche par ex. un groupe
  // de 2 adultes tenant dans le forfait de base sans aucun supplément.
  const construireGroupe = (item: CatalogueItem): GroupeLigne | undefined => {
    if (item.tarif_mode !== "groupe") return undefined;
    const extra = groupeExtraCounts(adultes, enfants, item.prix_groupe_base_pax);
    return {
      base: item.prix_groupe_base || 0,
      basePax: item.prix_groupe_base_pax || 0,
      extra1: extra.extra1,
      prixExtra1: item.prix_groupe_extra1 || 0,
      extraEnfants: extra.extraEnfants,
      prixExtraEnfant: item.prix_groupe_extra_enfant || 0,
    };
  };

  // Un transfert ne se facture pas "forfait + personne supplémentaire" : on
  // paie un véhicule entier, et c'est le nombre de voyageurs qui décide
  // lequel — voiture jusqu'à 3, van au-delà. Le libellé et le prix sont lus
  // dans les "Tarifs de transfert par zone" de la fiche catalogue, jamais
  // recalculés. Quand la fiche distingue plusieurs zones (transfert aéroport
  // de Hurghada : Hurghada / Sahl Hasheesh / Makadi / El Gouna), on retient
  // celle de l'hôtel du client ; s'il n'y a qu'un tarif pour ce véhicule
  // (transferts d'une ville à l'autre), il n'y a rien à départager.
  const construireTransfertVehicule = (item: CatalogueItem): TransfertVehiculeLigne | undefined => {
    const tarifs = (transfertTarifs[item.id] || []).filter((t) => t.zone.trim() && t.vehicule.trim());
    if (tarifs.length === 0) return undefined;
    const estVan = nbPersonnes > 3;
    const candidats = tarifs.filter((t) => {
      const v = deaccent(t.vehicule.toLowerCase());
      const vehiculeGroupe = v.includes("van") || v.includes("bus") || v.includes("minibus");
      return estVan ? vehiculeGroupe : !vehiculeGroupe;
    });
    if (candidats.length === 0) return undefined;
    const zone = deaccent(villeClient.trim().toLowerCase());
    const parZone = zone
      ? candidats.filter((t) => {
          const z = deaccent(t.zone.trim().toLowerCase());
          return z === zone || z.includes(zone) || zone.includes(z);
        })
      : [];
    const choisi = parZone.length === 1 ? parZone[0] : candidats.length === 1 ? candidats[0] : null;
    if (!choisi) {
      // Plusieurs zones possibles et aucune ne correspond à l'hôtel : on ne
      // choisit pas à la place de l'employée, elle corrigera le montant.
      toast(`Plusieurs tarifs de transfert pour "${item.nom}" — vérifie le véhicule et le prix à la main.`);
      return undefined;
    }
    // Au-delà de 8 voyageurs, aucun van standard : le tarif catalogue ne
    // vaut plus, il faut demander à Hossam (règle du glossaire, rappelée
    // sur toutes les fiches de transfert privatif).
    if (nbPersonnes > 8) {
      toast(`${nbPersonnes} personnes — au-delà de 8, le tarif van n'est plus garanti : à confirmer avec Hossam avant d'envoyer.`);
    }
    return { label: choisi.vehicule.trim(), prix: Number(choisi.prix) || 0 };
  };

  const construireRepartition = (item: CatalogueItem): RepartitionLigne[] | undefined => {
    if (item.tarif_mode === "groupe") return undefined;
    // pu_bebe_age porte l'info même quand pu_bebe vaut 0 (tarif "bébé"
    // gratuit ou tranche interdite) — ne jamais se fier au seul montant
    // pour décider si l'activité distingue un tarif enfant particulier.
    const distingue =
      item.pu_enfant !== item.pu_adulte ||
      item.pu_bebe > 0 ||
      item.pu_enfant_3ans > 0 ||
      !!(item.pu_bebe_age || "").trim();
    if (enfants === 0 || !distingue) return undefined;
    const tranches: RepartitionLigne[] = [];
    if (adultes > 0) tranches.push({ tranche: "adulte", label: item.pu_adulte_age || "Adulte", pu: item.pu_adulte, nb: adultes });
    const ages = extractAges(agesEnfants);
    if (ages.length > 0) {
      if (ages.length !== enfants) {
        toast(
          `${enfants} enfant(s) mais ${ages.length} âge(s) trouvé(s) dans "Âges enfants" — vérifie la répartition des prix.`
        );
      }
      const { tranches: trenchesAges, agesInterdits, commeAdulte } = repartirAgesEnfants(item, ages);
      tranches.push(...trenchesAges);
      if (commeAdulte > 0) {
        // Pas de tarif enfant du tout sur cette fiche (spa/massage...) —
        // fusionné dans la tranche adulte plutôt qu'affiché à 0€ par
        // erreur (compteurs.enfant ne monte jamais pour ces âges-là).
        const idxAdulte = tranches.findIndex((t) => t.tranche === "adulte");
        if (idxAdulte >= 0) tranches[idxAdulte] = { ...tranches[idxAdulte], nb: tranches[idxAdulte].nb + commeAdulte };
        else tranches.push({ tranche: "adulte", label: item.pu_adulte_age || "Adulte", pu: item.pu_adulte, nb: commeAdulte });
      }
      if (agesInterdits.length > 0) {
        toast(
          `"${item.nom}" est interdit à ${agesInterdits.length > 1 ? "ces âges" : "cet âge"} (${agesInterdits.join(", ")} ans) — non compté dans le prix, à retirer ou remplacer.`
        );
      }
    } else {
      // Pas d'âge connu du tout : impossible de distinguer bébé/3 ans/enfant
      // — repli sur le tarif enfant générique du catalogue plutôt que de
      // deviner un âge, avec un rappel explicite pour que l'employée pense à
      // préciser les âges si elle veut le prix exact.
      toast('Âges des enfants inconnus — tarif enfant générique appliqué. Renseigne "Âges enfants" pour affiner.');
      tranches.push({ tranche: "enfant", label: item.pu_enfant_age || "Enfant", pu: item.pu_enfant || item.pu_adulte, nb: enfants });
    }
    return tranches;
  };

  // Partie commune à toute activité ajoutée (date suggérée, taxe, créneau
  // obligatoire...) — extraite pour être réutilisée par le popup Safari Mix
  // Quad/Buggy (qui ne calcule ni repartition ni groupe, juste `vehicules`).
  const construireEtAjouterLigne = (item: CatalogueItem, extra: Partial<Ligne>) => {
    // Toutes les dates déjà couvertes par une autre ligne, y compris les
    // jours intermédiaires d'une activité sur plusieurs jours (croisière,
    // Louxor 2 jours...) — sinon rien n'empêchait de proposer une seconde
    // activité en plein milieu d'une croisière déjà en cours.
    const datesDejaUtilisees = new Set<string>();
    lignes.forEach((l) => {
      if (!l.date) return;
      if (l.dateFin && l.dateFin !== l.date) {
        datesInRange(l.date, l.dateFin).forEach((d) => datesDejaUtilisees.add(d));
      } else {
        datesDejaUtilisees.add(l.date);
      }
    });
    // Le premier et le dernier jour du séjour sont presque toujours les
    // vraies dates d'arrivée/de départ du client (vol, transfert...), pas
    // des jours disponibles pour une excursion — on ne les propose jamais
    // par défaut, même si l'employée peut toujours les choisir à la main.
    const joursCandidats = joursSejour.length > 2 ? joursSejour.slice(1, -1) : joursSejour;
    const estMultiJours = item.categorie === "Séjour multi-jours";
    // Un circuit multi-villes (ex. "Circuit Découverte & Mer Rouge (Le
    // Caire / Louxor / Hurghada)") ne mentionne pas toujours son nombre de
    // jours dans le nom — sans ça, parseDureeJours renvoie null. On
    // n'invente jamais une durée : le champ Date de fin reste proposé
    // (l'employée la complète elle-même) mais aucune date de fin n'est
    // suggérée automatiquement (durée inconnue = pas de fin calculable).
    const dureeJoursParsee = estMultiJours ? parseDureeJours(item.nom) : null;
    const dureeJours = dureeJoursParsee || 1;
    const suggestion = suggererDateLigne(item, joursCandidats, datesDejaUtilisees, dureeJours);
    if (joursSejour.length > 0 && !suggestion) {
      const joursDispo = normalizeJoursDisponibles(item.jours_disponibles);
      if (joursDispo.length > 0 && joursDispo.length < 7) {
        toast(`Aucun jour du séjour ne tombe un jour de circulation de "${item.nom}" (${joursDispo.join(", ")}) — date à choisir à la main.`);
      } else if (dureeJours > 1) {
        toast(`Pas assez de jours consécutifs libres dans le séjour pour "${item.nom}" (${dureeJours} jours) — dates à choisir à la main.`);
      }
    }
    if (estMultiJours && dureeJoursParsee === null) {
      toast(`Durée de "${item.nom}" inconnue (pas de nombre de jours dans son nom) — complète la date de fin toi-même.`);
    }
    const creneauRequis = (item.champs_requis_liste || []).includes(CRENEAU_REQUIS);
    const siteCaireRequis = (item.champs_requis_liste || []).includes(CHAMP_SITE_VISITE_CAIRE);
    // Certaines excursions ne partent pas de Hurghada (déjà sur place à
    // Louxor/Le Caire, croisières, Siwa...) — jamais la taxe hôtel↔point de
    // rendez-vous Hurghada dans ce cas, quelle que soit la zone de l'hôtel.
    const taxeApplicable = excluTaxeTransfertHurghada(item) ? 0 : taxeTransfertMontant;
    if (item.tarif_mode === "groupe" && item.prix_groupe_note?.trim()) {
      // Ex. Yacht privé (petit modèle) : prix variable selon disponibilité,
      // jamais annoncé au client sans vérification — cf. fiche catalogue.
      toast(item.prix_groupe_note.trim());
    }
    const id = nextLigneId();
    setLignesOuvertes((prev) => new Set(prev).add(id));
    setLignes((prev) => [
      ...prev,
      {
        id,
        catalogueItemId: item.id,
        nom: item.nom,
        date: suggestion?.debut || "",
        // Durée inconnue : jamais une fin égale au début qui laisserait
        // croire à tort à un circuit d'un seul jour — champ vide, à
        // l'employée de la renseigner elle-même.
        ...(estMultiJours ? { dateFin: dureeJoursParsee ? suggestion?.fin || "" : "" } : {}),
        prixParPersonne: item.pu_adulte || 0,
        nbPersonnes: nbPersonnes || 2,
        remise: 0,
        remiseLabel: "",
        taxeTransfert: taxeApplicable,
        options: [],
        ...(creneauRequis ? { creneau: "" } : {}),
        ...(siteCaireRequis ? { siteCaire: "" } : {}),
        ...extra,
      },
    ]);
    setActiviteQuery("");
  };

  const addLigne = (item: CatalogueItem) => {
    if (item.nom === NOM_MIX_QUAD_BUGGY) {
      setMixQuadBuggyItem(item);
      setNbQuadPopup(1);
      setNbBuggyPopup(0);
      return;
    }
    const transfertVehicule = construireTransfertVehicule(item);
    if (transfertVehicule) {
      construireEtAjouterLigne(item, { transfertVehicule });
      return;
    }
    construireEtAjouterLigne(item, { repartition: construireRepartition(item), groupe: construireGroupe(item) });
  };

  const confirmerMixQuadBuggy = () => {
    if (!mixQuadBuggyItem) return;
    if (nbQuadPopup === 0 && nbBuggyPopup === 0) {
      toast("Choisis au moins un quad ou un buggy.");
      return;
    }
    const vehicules: VehiculeLigne[] = [
      ...(nbQuadPopup > 0 ? [{ label: "quad", pu: PRIX_QUAD, nb: nbQuadPopup }] : []),
      ...(nbBuggyPopup > 0 ? [{ label: "buggy", pu: PRIX_BUGGY, nb: nbBuggyPopup }] : []),
    ];
    construireEtAjouterLigne(mixQuadBuggyItem, { vehicules });
    setMixQuadBuggyItem(null);
  };

  // Taxe de transfert vendue seule, sans activité — même montant que celui
  // ajouté automatiquement à chaque activité (matchTransfertTaxe, référence
  // HELP), juste sous forme de ligne autonome pour un devis qui n'en a pas
  // besoin ailleurs.
  const addTaxeSeule = () => {
    const id = nextLigneId();
    setLignesOuvertes((prev) => new Set(prev).add(id));
    setLignes((prev) => [
      ...prev,
      {
        id,
        catalogueItemId: "",
        nom: "Taxe de transfert",
        date: joursSejour[0] || "",
        prixParPersonne: 0,
        nbPersonnes: nbPersonnes || 2,
        remise: 0,
        remiseLabel: "",
        taxeTransfert: taxeTransfertMontant,
        options: [],
        estTaxeSeule: true,
      },
    ]);
  };

  const updateLigne = (id: string, patch: Partial<Ligne>) => {
    setLignes((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  };

  const updateRepartitionRow = (ligneId: string, index: number, patch: Partial<RepartitionLigne>) => {
    setLignes((prev) =>
      prev.map((l) => {
        if (l.id !== ligneId || !l.repartition) return l;
        const repartition = l.repartition.map((r, i) => (i === index ? { ...r, ...patch } : r));
        return { ...l, repartition };
      })
    );
  };

  const removeLigne = (id: string) => {
    setLignes((prev) => prev.filter((l) => l.id !== id));
  };

  const nbPersonnesLigne = (l: Ligne) =>
    l.repartition && l.repartition.length > 0 ? l.repartition.reduce((s, r) => s + r.nb, 0) : l.nbPersonnes;

  // Un accompagnateur (plongée, quad...) ne se déduit jamais des
  // adultes/enfants du séjour — toujours ajouté au cas par cas, comme
  // partout ailleurs dans l'app (participants_accompagnateurs). On le
  // retire d'un adulte du groupe (repli le plus fréquent : c'est
  // généralement un adulte qui accompagne sans participer) plutôt que de
  // gonfler l'effectif total sans que l'employée s'en aperçoive — reste
  // ajustable à la main ensuite.
  const addAccompagnateur = (ligneId: string, item: CatalogueItem) => {
    setLignes((prev) =>
      prev.map((l) => {
        if (l.id !== ligneId) return l;
        if (l.repartition?.some((r) => r.tranche === "accompagnateur")) return l;
        const base: RepartitionLigne[] =
          l.repartition && l.repartition.length > 0
            ? l.repartition
            : [{ tranche: "adulte", label: item.pu_adulte_age || "Adulte", pu: item.pu_adulte, nb: nbPersonnesLigne(l) }];
        const adulteIdx = base.findIndex((r) => r.tranche === "adulte");
        const repartition = base.map((r, i) => (i === adulteIdx ? { ...r, nb: Math.max(r.nb - 1, 0) } : r));
        repartition.push({
          tranche: "accompagnateur",
          label: item.pu_accompagnateur_age || "Accompagnateur",
          pu: item.pu_accompagnateur,
          nb: 1,
        });
        return { ...l, repartition };
      })
    );
  };

  const removeAccompagnateur = (ligneId: string) => {
    setLignes((prev) =>
      prev.map((l) =>
        l.id === ligneId && l.repartition
          ? { ...l, repartition: l.repartition.filter((r) => r.tranche !== "accompagnateur") }
          : l
      )
    );
  };

  const addOption = (ligneId: string, co: CatalogueOption) => {
    const ligne = lignes.find((l) => l.id === ligneId);
    if (!ligne) return;
    const nouvelleOption: LigneOption = {
      id: nextLigneId(),
      nom: co.nom,
      prix: co.prix,
      mode: co.mode,
      quantite: co.mode === "personne" ? nbPersonnesLigne(ligne) || 1 : 1,
    };
    updateLigne(ligneId, { options: [...(ligne.options || []), nouvelleOption] });
  };

  const updateOption = (ligneId: string, optionId: string, patch: Partial<LigneOption>) => {
    setLignes((prev) =>
      prev.map((l) =>
        l.id === ligneId
          ? { ...l, options: (l.options || []).map((o) => (o.id === optionId ? { ...o, ...patch } : o)) }
          : l
      )
    );
  };

  const removeOption = (ligneId: string, optionId: string) => {
    setLignes((prev) =>
      prev.map((l) => (l.id === ligneId ? { ...l, options: (l.options || []).filter((o) => o.id !== optionId) } : l))
    );
  };

  const moisLabel =
    (dateDebut && dateFin ? `du ${fmtDDMonth(dateDebut)} au ${fmtDDMonth(dateFin)}` : "") ||
    moisLabelFromDates(lignes.map((l) => l.date)) ||
    moisLabelFromDates([dateDebut, dateFin]);

  const texte = useMemo(
    () => buildRedactionText(moisLabel, adultes, enfants, hotel, lignes, catalogue, agesEnfants, villeClient),
    [moisLabel, adultes, enfants, hotel, lignes, catalogue, agesEnfants, villeClient]
  );

  // Programme détaillé (déroulé complet de chaque activité, demande de
  // Mélanie 2026-11-30) à côté du message court habituel — deux onglets,
  // voir modeMessage plus bas.
  const [modeMessage, setModeMessage] = useState<"simple" | "detaille">("simple");
  const texteDetaille = useMemo(
    () =>
      buildRedactionTextDetaille(
        moisLabel,
        adultes,
        enfants,
        hotel,
        lignes,
        catalogue,
        catalogueJours || {},
        agesEnfants,
        villeClient
      ),
    [moisLabel, adultes, enfants, hotel, lignes, catalogue, catalogueJours, agesEnfants, villeClient]
  );
  const texteActif = modeMessage === "detaille" ? texteDetaille : texte;

  const totalGeneral = lignes.reduce((s, l) => s + ligneTotal(l), 0);

  const copyTexte = async () => {
    try {
      await navigator.clipboard.writeText(texteActif);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard indisponible, ignorer
    }
  };

  // Construit les champs `reservations` pour une Ligne du programme —
  // extrait de addToClient pour être réutilisé aussi par
  // genererDevisSansLead (dossier temporaire, voir plus bas), sans dupliquer
  // cette grosse logique de répartition des tarifs.
  const champsReservationPourLigne = (l: Ligne, item: CatalogueItem | undefined, villeClientLigne: string) => {
    const totalPersonnesLigne = Math.max(nbPersonnesLigne(l), 1);
    const remisePersonne = l.remise > 0 ? l.remise / totalPersonnesLigne : 0;
    const parAdulte = l.repartition?.find((r) => r.tranche === "adulte");
    const parEnfant = l.repartition?.find((r) => r.tranche === "enfant");
    const parEnfant3 = l.repartition?.find((r) => r.tranche === "enfant_3ans");
    const parBebe = l.repartition?.find((r) => r.tranche === "bebe");
    const parAccompagnateur = l.repartition?.find((r) => r.tranche === "accompagnateur");
    const champsRepartition = l.estTaxeSeule
      ? {
          tarif_mode: "personne" as const,
          participants_adultes: 0,
          pu_adulte: 0,
          pax_override: "Taxe de transfert",
        }
      : l.vehicules
      ? {
          // Aucune colonne dédiée à "plusieurs types de véhicules à
          // l'unité" — on réutilise le forfait groupe (déjà supporté
          // partout ailleurs dans l'app) avec le total déjà calculé
          // comme base, et le détail lisible dans pax_override.
          tarif_mode: "groupe" as const,
          prix_groupe_base: Math.max(l.vehicules.reduce((s, v) => s + v.pu * v.nb, 0) - l.remise, 0),
          pax_override: l.vehicules
            .filter((v) => v.nb > 0)
            .map((v) => `${v.nb} ${v.label}${v.nb > 1 ? "s" : ""}`)
            .join(", "),
        }
      : l.transfertVehicule
      ? {
          // Un véhicule entier, pas un prix par tête : on l'enregistre en
          // forfait groupe (seul mode "prix global" que la fiche client
          // sait afficher) et le véhicule retenu reste lisible dans
          // pax_override, pour que personne n'ait à le redeviner.
          tarif_mode: "groupe" as const,
          prix_groupe_base: Math.max(l.transfertVehicule.prix - l.remise, 0),
          pax_override: `${l.transfertVehicule.label} — ${nbPersonnesLigne(l)} personnes`,
        }
      : l.groupe
      ? {
          tarif_mode: "groupe" as const,
          participants_adultes: nbPersonnesLigne(l),
          prix_groupe_base: Math.max(l.groupe.base - l.remise, 0),
          prix_groupe_extra1: l.groupe.prixExtra1,
          prix_groupe_extra_enfant: l.groupe.prixExtraEnfant,
          participants_extra1: l.groupe.extra1,
          participants_extra_enfants: l.groupe.extraEnfants,
          pax_override: `${nbPersonnesLigne(l)} personnes`,
        }
      : l.repartition
      ? {
          tarif_mode: "personne" as const,
          participants_adultes: parAdulte?.nb || 0,
          participants_enfants: parEnfant?.nb || 0,
          participants_bebes: parBebe?.nb || 0,
          participants_enfants_3ans: parEnfant3?.nb || 0,
          participants_accompagnateurs: parAccompagnateur?.nb || 0,
          pu_adulte: Math.max((parAdulte?.pu || 0) - remisePersonne, 0),
          pu_enfant: Math.max((parEnfant?.pu || 0) - remisePersonne, 0),
          pu_bebe: Math.max((parBebe?.pu || 0) - remisePersonne, 0),
          pu_enfant_3ans: Math.max((parEnfant3?.pu || 0) - remisePersonne, 0),
          pu_accompagnateur: Math.max((parAccompagnateur?.pu || 0) - remisePersonne, 0),
          pax_override: "",
        }
      : {
          tarif_mode: "personne" as const,
          participants_adultes: l.nbPersonnes,
          pu_adulte: l.remise > 0 ? Math.max(l.prixParPersonne - l.remise / Math.max(l.nbPersonnes, 1), 0) : l.prixParPersonne,
          pax_override: `${l.nbPersonnes} personnes`,
        };
    return {
      nom_activite: l.nom,
      catalogue_item_id: l.catalogueItemId || null,
      participants_mode: "custom" as const,
      ...champsRepartition,
      horaire_approx: item?.horaire_approx || "",
      inclus: (item?.inclus_liste || []).join(", ") || item?.inclus || "",
      non_inclus: (item?.non_inclus_liste || []).join(", ") || item?.non_inclus || "",
      a_prevoir: (item?.a_prevoir_liste || []).join(", ") || item?.a_prevoir || "",
      point_rdv: item?.point_rdv || "",
      creneau: l.creneau || "",
      site_caire: l.siteCaire || "",
      photo_path: item?.photo_path || "",
      date_debut: l.date || null,
      date_fin: l.dateFin && l.dateFin !== l.date ? l.dateFin : null,
      transfert_inclus: !(l.taxeTransfert > 0),
      transfert_montant: l.taxeTransfert || 0,
      zone_transfert: villeClientLigne,
    };
  };

  // genererDevisApres : une fois les activités enregistrées, génère
  // directement le devis PDF avec les réservations qui viennent d'être
  // créées — évite de rouvrir la fiche complète juste pour ce PDF
  // (demande de Mélanie, 2026-10-20). Le devis n'exclut que les
  // réservations "Annulée" (voir generateClientDocument.ts), donc
  // fonctionne tel quel même si tout est encore en Brouillon (prospect
  // pas confirmé).
  const addToClient = async (genererDevisApres = false) => {
    if (!clientId) {
      toast("Choisis un lead pour y ajouter ces activités.");
      return;
    }
    if (lignes.length === 0) {
      toast("Ajoute au moins une activité au programme.");
      return;
    }
    const ligneSansCreneau = lignes.find((l) => l.creneau !== undefined && !l.creneau);
    if (ligneSansCreneau) {
      toast(`Choisis le créneau (matin / après-midi / coucher de soleil) de "${ligneSansCreneau.nom}" avant d'ajouter au dossier.`);
      return;
    }
    const ligneSansSiteCaire = lignes.find((l) => l.siteCaire !== undefined && !l.siteCaire);
    if (ligneSansSiteCaire) {
      toast(`Choisis le site visité au Caire de "${ligneSansSiteCaire.nom}" avant d'ajouter au dossier.`);
      return;
    }
    setSaving(true);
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
    const reservationsInserees: Reservation[] = [];
    const resaOptionsInserees: Record<string, ReservationOption[]> = {};
    // Triées par date avant insertion — sinon les activités apparaissaient
    // dans le devis dans l'ordre où elles ont été ajoutées à l'écran, pas
    // dans l'ordre chronologique du séjour (demande de Mélanie, 2026-11-30).
    for (const l of lignesTriees(lignes)) {
      const item = catalogue.find((a) => a.id === l.catalogueItemId);
      const champsLigne = champsReservationPourLigne(l, item, villeClient);
      const { data: inserted, error } = await supabase
        .from("reservations")
        .insert({
          client_id: clientId,
          ...champsLigne,
          cree_par_id: user?.id || null,
          cree_par_nom: creeParNom,
          statut_resa: clientSelectionne?.statut === "Client confirmé" ? "Confirmée" : "Brouillon",
        })
        .select()
        .single();
      if (error || !inserted) {
        toast("Échec de l'ajout d'une activité.");
        setSaving(false);
        return;
      }
      reservationsInserees.push(inserted as Reservation);
      const optionsLigne: ReservationOption[] = [];
      for (const o of l.options || []) {
        const { data: insertedOption, error: optError } = await supabase
          .from("reservation_options")
          .insert({
            reservation_id: inserted.id,
            nom: o.nom,
            prix: o.prix,
            quantite: o.mode === "personne" ? o.quantite : 1,
            prix_compte_ailleurs: false,
            verrouille: false,
          })
          .select()
          .single();
        if (optError) toast(`Activité ajoutée mais échec de l'option "${o.nom}".`);
        else if (insertedOption) optionsLigne.push(insertedOption as ReservationOption);
      }
      if (optionsLigne.length) resaOptionsInserees[inserted.id] = optionsLigne;
    }
    setSaving(false);
    toast(`${lignes.length} activité(s) ajoutée(s) au dossier.`, "success");
    if (genererDevisApres && clientSelectionne) {
      generateClientDocument("devis", clientSelectionne, reservationsInserees, resaOptionsInserees, undefined, undefined, catalogue, catalogueJours);
    }
    // Une fois enregistré dans le vrai dossier, le brouillon local n'a plus
    // de raison d'être repris — sinon la prochaine ouverture de l'onglet
    // réafficherait un programme déjà traité.
    setLignes([]);
    try {
      window.localStorage.removeItem(DRAFT_KEY);
    } catch {
      // tant pis
    }
  };

  const genererDevisSansLead = async () => {
    if (lignes.length === 0) {
      toast("Ajoute au moins une activité au programme.");
      return;
    }
    if (!devisNom.trim()) {
      toast("Le nom est nécessaire pour le devis.");
      return;
    }
    // Mêmes garde-fous que addToClient — sans ça, une activité Caire sans
    // site choisi (donc sans supplément GEM) ou une demi-journée sans
    // créneau partait quand même dans le devis, silencieusement incomplète
    // (demande de Mélanie, 2026-11-30).
    const ligneSansCreneauDevis = lignes.find((l) => l.creneau !== undefined && !l.creneau);
    if (ligneSansCreneauDevis) {
      toast(`Choisis le créneau (matin / après-midi / coucher de soleil) de "${ligneSansCreneauDevis.nom}" avant de générer le devis.`);
      return;
    }
    const ligneSansSiteCaireDevis = lignes.find((l) => l.siteCaire !== undefined && !l.siteCaire);
    if (ligneSansSiteCaireDevis) {
      toast(`Choisis le site visité au Caire de "${ligneSansSiteCaireDevis.nom}" avant de générer le devis.`);
      return;
    }
    setDevisGenerating(true);
    const { data: tempClient, error: clientError } = await supabase
      .from("clients")
      .insert({
        ...EMPTY_CLIENT,
        nom: devisNom.trim(),
        telephone: devisWhatsapp.trim(),
        email: devisEmail.trim(),
        hotel: devisHotel.trim(),
        date_debut: devisDateDebut || null,
        date_fin: devisDateFin || null,
        adultes,
        enfants,
        ages_enfants: agesEnfants,
        statut: "Prospect",
      })
      .select()
      .single();
    if (clientError || !tempClient) {
      toast("Échec de la génération du devis.");
      setDevisGenerating(false);
      return;
    }
    const villeClientDevis = matchHotel(devisHotel, hotels)?.ville || "";
    const tempReservationIds: string[] = [];
    const reservationsInserees: Reservation[] = [];
    const resaOptionsInserees: Record<string, ReservationOption[]> = {};
    // Triées par date — même correctif que addToClient ci-dessus.
    for (const l of lignesTriees(lignes)) {
      const item = catalogue.find((a) => a.id === l.catalogueItemId);
      const champsLigne = champsReservationPourLigne(l, item, villeClientDevis);
      const { data: inserted, error } = await supabase
        .from("reservations")
        .insert({ client_id: tempClient.id, ...champsLigne, statut_resa: "Confirmée" })
        .select()
        .single();
      if (error || !inserted) continue;
      tempReservationIds.push(inserted.id);
      reservationsInserees.push(inserted as Reservation);
      const optionsLigne: ReservationOption[] = [];
      for (const o of l.options || []) {
        const { data: insertedOption } = await supabase
          .from("reservation_options")
          .insert({
            reservation_id: inserted.id,
            nom: o.nom,
            prix: o.prix,
            quantite: o.mode === "personne" ? o.quantite : 1,
            prix_compte_ailleurs: false,
            verrouille: false,
          })
          .select()
          .single();
        if (insertedOption) optionsLigne.push(insertedOption as ReservationOption);
      }
      if (optionsLigne.length) resaOptionsInserees[inserted.id] = optionsLigne;
    }
    generateClientDocument("devis", tempClient as Client, reservationsInserees, resaOptionsInserees, undefined, undefined, catalogue, catalogueJours);
    // Dossier jamais destiné à rester — supprimé aussitôt le PDF généré,
    // rien ne doit en subsister dans le CRM.
    await supabase.from("reservation_options").delete().in("reservation_id", tempReservationIds);
    await supabase.from("reservations").delete().eq("client_id", tempClient.id);
    await supabase.from("clients").delete().eq("id", tempClient.id);
    setDevisGenerating(false);
    setDevisModalOpen(false);
    setDevisNom("");
    setDevisWhatsapp("");
    setDevisEmail("");
    setDevisHotel("");
    setDevisDateDebut("");
    setDevisDateFin("");
    toast("Devis généré.", "success");
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-6">
      <div>
        <h2 className="font-heading text-xl font-semibold text-[#171717]">Rédaction d&apos;un programme</h2>
        <p className="mt-1 text-sm text-neutral-500">
          Cherche le lead, confirme ses dates et le nombre de participants, puis ajoute les activités une par
          une depuis le catalogue — la date proposée respecte les jours de disponibilité de l&apos;activité, et
          le prix par personne (ou par tranche d&apos;âge), la taxe de transfert, les options et le total se
          calculent tout seuls, prêt à copier-coller.
        </p>
      </div>

      <div className="rounded-md border border-dashed border-neutral-300 bg-white p-3">
        <label className="text-xs text-neutral-500">
          Lead
          <div className="relative mt-1">
            <input
              type="text"
              value={clientId ? clientSelectionne?.nom || "" : clientQuery}
              onChange={(e) => {
                setClientId("");
                setClientQuery(e.target.value);
              }}
              onFocus={() => setClientFocused(true)}
              onBlur={() => setTimeout(() => setClientFocused(false), 150)}
              placeholder="Rechercher par nom ou téléphone…"
              className="input"
            />
            {clientFocused && qClient.length >= 2 && (
              <div className="absolute left-0 right-0 top-full z-40 mt-1 max-h-72 overflow-y-auto rounded-md border border-[#eaeaea] bg-white shadow-lg">
                {clientsFiltres.length === 0 && (
                  <div className="p-3 text-sm text-neutral-400">Aucun résultat.</div>
                )}
                {onCreateClient && (
                  <button
                    type="button"
                    disabled={creatingLead}
                    onMouseDown={creerNouveauLead}
                    className="block w-full border-b border-[#eaeaea] px-3 py-2 text-left text-sm font-medium text-[#C9973E] hover:bg-[#fafafa] disabled:opacity-50"
                  >
                    {creatingLead ? "Création…" : `+ Créer « ${clientQuery.trim()} » comme nouveau lead`}
                  </button>
                )}
                {clientsFiltres.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onMouseDown={() => selectClient(c)}
                    className="block w-full px-3 py-2 text-left text-sm hover:bg-[#fafafa]"
                  >
                    <span className="font-medium text-[#171717]">{c.nom || "Sans nom"}</span>
                    {c.telephone && <span className="ml-2 text-xs text-neutral-400">{c.telephone}</span>}
                    <span className="ml-2 text-xs text-neutral-400">— {c.statut}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </label>

        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <label className="text-xs text-neutral-500">
            Arrivée
            <input type="date" value={dateDebut} onChange={(e) => setDateDebut(e.target.value)} className="input mt-1" />
          </label>
          <label className="text-xs text-neutral-500">
            Départ
            <input type="date" value={dateFin} onChange={(e) => setDateFin(e.target.value)} className="input mt-1" />
          </label>
          <label className="text-xs text-neutral-500">
            Adultes
            <input
              type="number"
              min={0}
              value={adultes}
              onChange={(e) => setAdultes(Math.max(0, Number(e.target.value)))}
              className="input mt-1"
            />
          </label>
          <label className="text-xs text-neutral-500">
            Enfants
            <input
              type="number"
              min={0}
              value={enfants}
              onChange={(e) => setEnfants(Math.max(0, Number(e.target.value)))}
              className="input mt-1"
            />
          </label>
          {enfants > 0 && (
            <label className="col-span-2 text-xs text-neutral-500 sm:col-span-4">
              Âges enfants (ex. 6, 9 et 14 ans) — sert à appliquer le bon tarif catalogue par tranche d&apos;âge
              <input
                type="text"
                value={agesEnfants}
                onChange={(e) => setAgesEnfants(e.target.value)}
                placeholder="ex. 2, 6 et 9 ans"
                className="input mt-1"
              />
            </label>
          )}
          <label className="col-span-2 text-xs text-neutral-500 sm:col-span-4">
            Hôtel
            <input type="text" value={hotel} onChange={(e) => setHotel(e.target.value)} className="input mt-1" />
            {villeClient && villeClient.toLowerCase() !== "hurghada" && (
              <span className="mt-1 block text-[11px] text-[#8B4531]">
                {taxeResultat.type === "montant" &&
                  `Zone ${villeClient} — taxe de transfert ${eurosVirgule(taxeTransfertMontant)} ajoutée automatiquement à chaque activité.`}
                {taxeResultat.type === "a_demander" && `Zone ${villeClient} — ${taxeResultat.note}.`}
                {taxeResultat.type === "aucune" &&
                  `Zone ${villeClient} — aucune tranche de taxe connue pour ce groupe (voir HELP).`}
              </span>
            )}
            {taxeResultat.type === "montant" && (
              <button
                type="button"
                onClick={addTaxeSeule}
                className="mt-1.5 text-[11px] font-medium text-[#0F5C56] hover:underline"
              >
                + Ajouter la taxe de transfert seule ({eurosVirgule(taxeTransfertMontant)})
              </button>
            )}
          </label>
        </div>
      </div>

      <div className="rounded-md border border-dashed border-neutral-300 bg-white p-3">
        <label className="text-xs text-neutral-500">
          + Ajouter une activité
          <div className="relative mt-1">
            <input
              type="text"
              value={activiteQuery}
              onChange={(e) => setActiviteQuery(e.target.value)}
              placeholder="Chercher une activité du catalogue…"
              className="input"
            />
            {activitesFiltrees.length > 0 && (
              <div className="absolute left-0 right-0 top-full z-40 mt-1 max-h-72 overflow-y-auto rounded-md border border-[#eaeaea] bg-white shadow-lg">
                {activitesFiltrees.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onMouseDown={() => addLigne(a)}
                    className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-[#fafafa]"
                  >
                    <span className="font-medium text-[#171717]">{a.nom}</span>
                    <span className="ml-2 text-xs text-neutral-400">
                      {a.tarif_mode === "groupe"
                        ? `Forfait ${eurosVirgule(a.prix_groupe_base || 0)} (${a.prix_groupe_base_pax || 0} pers.)`
                        : eurosVirgule(a.pu_adulte || 0)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </label>

        {lignes.length > 0 && (
          <div className="mt-3 space-y-2">
            {lignes.map((l) => {
              const item = catalogue.find((a) => a.id === l.catalogueItemId);
              const joursDispo = item ? normalizeJoursDisponibles(item.jours_disponibles) : [];
              const contrainteJours = joursDispo.length > 0 && joursDispo.length < 7;
              const catOptions = item ? catalogueOptions[item.id] || [] : [];
              const optionsDisponibles = catOptions.filter((co) => !(l.options || []).some((o) => o.nom === co.nom));
              const ouverte = lignesOuvertes.has(l.id);
              return (
                <div key={l.id} className="rounded-md border border-neutral-200 p-2.5">
                  <div
                    className="flex cursor-pointer items-center gap-2"
                    onClick={() => toggleLigneOuverte(l.id)}
                  >
                    <span className="shrink-0 text-neutral-400">{ouverte ? "▼" : "▶"}</span>
                    <span className="flex-1 truncate text-sm font-medium text-[#171717]">
                      {l.nom || "Activité"}
                    </span>
                    {l.date && (
                      <span className="shrink-0 text-xs text-neutral-400">
                        {l.dateFin && l.dateFin !== l.date
                          ? `${fmtDDMonth(l.date)} → ${fmtDDMonth(l.dateFin)}`
                          : fmtDDMonth(l.date)}
                      </span>
                    )}
                    <span className="shrink-0 font-amounts text-xs font-medium text-[#0F5C56]">
                      {eurosVirgule(ligneTotal(l))}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeLigne(l.id);
                      }}
                      className="shrink-0 text-xs text-red-600 hover:underline"
                    >
                      Retirer
                    </button>
                  </div>
                  {ouverte && (
                  <>
                  <div className="mt-2 flex items-start gap-2">
                    <input
                      type="text"
                      value={l.nom}
                      onChange={(e) => updateLigne(l.id, { nom: e.target.value })}
                      className="input flex-1 text-sm"
                    />
                  </div>
                  {/\ben bus\b/i.test(l.nom) && (
                    <p className="mt-1 text-xs font-medium text-red-600">
                      Déconseillé — formule mini-bus recommandée par l&apos;agence.
                    </p>
                  )}
                  <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <label className="text-[11px] text-neutral-500">
                      Date
                      <input
                        type="date"
                        value={l.date}
                        onChange={(e) => updateLigne(l.id, { date: e.target.value })}
                        className="input mt-0.5 text-sm"
                      />
                      {contrainteJours && (
                        <span className="mt-0.5 block text-[10px] text-[#8B4531]">
                          Circule uniquement : {joursDispo.join(", ")}
                        </span>
                      )}
                    </label>
                    {l.dateFin !== undefined && (
                      <label className="text-[11px] text-neutral-500">
                        Date de fin
                        <input
                          type="date"
                          value={l.dateFin}
                          onChange={(e) => updateLigne(l.id, { dateFin: e.target.value })}
                          className="input mt-0.5 text-sm"
                        />
                      </label>
                    )}
                    {l.creneau !== undefined && (
                      <label className="text-[11px] text-neutral-500">
                        Créneau *
                        <select
                          value={l.creneau}
                          onChange={(e) => updateLigne(l.id, { creneau: e.target.value })}
                          className={`input mt-0.5 text-sm ${!l.creneau ? "border-red-300" : ""}`}
                        >
                          <option value="">— Choisir —</option>
                          {creneauxDisponiblesPour(l.nom || "").map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                        {!l.creneau && <span className="mt-0.5 block text-[10px] text-red-600">Obligatoire</span>}
                      </label>
                    )}
                    {l.siteCaire !== undefined && (
                      <label className="text-[11px] text-neutral-500">
                        Site visité au Caire *
                        <select
                          value={l.siteCaire}
                          onChange={(e) => updateLigne(l.id, { siteCaire: e.target.value })}
                          className={`input mt-0.5 text-sm ${!l.siteCaire ? "border-red-300" : ""}`}
                        >
                          <option value="">— Choisir —</option>
                          {SITES_CAIRE.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                        {!l.siteCaire && <span className="mt-0.5 block text-[10px] text-red-600">Obligatoire</span>}
                        {l.siteCaire === "Grand Egyptian Museum (nouveau musée)" && (
                          <span className="mt-0.5 block text-[10px] text-[#8B4531]">
                            + supplément 20€/adulte, 10€/enfant
                          </span>
                        )}
                      </label>
                    )}
                    {!l.repartition && !l.groupe && !l.vehicules && !l.transfertVehicule && !l.estTaxeSeule && (
                      <>
                        <label className="text-[11px] text-neutral-500">
                          Prix / personne (€)
                          <input
                            type="number"
                            min={0}
                            value={l.prixParPersonne}
                            onChange={(e) => updateLigne(l.id, { prixParPersonne: Math.max(0, Number(e.target.value)) })}
                            className="input mt-0.5 text-sm"
                          />
                        </label>
                        <label className="text-[11px] text-neutral-500">
                          Nb personnes (ligne)
                          <input
                            type="number"
                            min={0}
                            value={l.nbPersonnes}
                            onChange={(e) => updateLigne(l.id, { nbPersonnes: Math.max(0, Number(e.target.value)) })}
                            className="input mt-0.5 text-sm"
                          />
                        </label>
                      </>
                    )}
                    <label className="text-[11px] text-neutral-500">
                      Taxe de transfert (€)
                      <input
                        type="number"
                        min={0}
                        value={l.taxeTransfert}
                        onChange={(e) => updateLigne(l.id, { taxeTransfert: Math.max(0, Number(e.target.value)) })}
                        className="input mt-0.5 text-sm"
                      />
                    </label>
                  </div>

                  {l.repartition && l.repartition.length > 0 && (
                    <div className="mt-2 space-y-1 rounded-md bg-[#fafafa] p-2">
                      <p className="text-[11px] font-medium text-neutral-500">Répartition par tranche d&apos;âge</p>
                      {l.repartition.map((r, idx) => (
                        <div key={idx} className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="w-28 shrink-0 font-medium text-[#171717]">
                            {r.tranche === "adulte"
                              ? "Adulte"
                              : r.tranche === "accompagnateur"
                              ? "Accompagnateur"
                              : r.label || "Enfant"}
                          </span>
                          <input
                            type="number"
                            min={0}
                            value={r.pu}
                            onChange={(e) => updateRepartitionRow(l.id, idx, { pu: Math.max(0, Number(e.target.value)) })}
                            className="input w-20 text-xs"
                          />
                          <span className="text-neutral-400">€ ×</span>
                          <input
                            type="number"
                            min={0}
                            value={r.nb}
                            onChange={(e) => updateRepartitionRow(l.id, idx, { nb: Math.max(0, Number(e.target.value)) })}
                            className="input w-16 text-xs"
                          />
                          <span className="text-neutral-500">= {eurosVirgule(r.pu * r.nb)}</span>
                          {r.tranche === "accompagnateur" && (
                            <button
                              type="button"
                              onClick={() => removeAccompagnateur(l.id)}
                              className="text-red-600"
                            >
                              ✕
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                  {item &&
                    item.pu_accompagnateur > 0 &&
                    !l.groupe &&
                    !l.estTaxeSeule &&
                    !l.repartition?.some((r) => r.tranche === "accompagnateur") && (
                      <button
                        type="button"
                        onClick={() => addAccompagnateur(l.id, item)}
                        className="mt-2 rounded-full border border-dashed border-neutral-300 px-2.5 py-1 text-[11px] text-neutral-500 hover:border-[#171717] hover:text-[#171717]"
                      >
                        + Accompagnateur ({eurosVirgule(item.pu_accompagnateur)})
                      </button>
                    )}

                  {l.groupe && (
                    <div className="mt-2 space-y-1 rounded-md bg-[#fafafa] p-2 text-xs">
                      <p className="text-[11px] font-medium text-neutral-500">
                        Forfait groupe — {l.groupe.basePax} pers. incluse(s)
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="w-36 shrink-0 font-medium text-[#171717]">Forfait de base</span>
                        <input
                          type="number"
                          min={0}
                          value={l.groupe.base}
                          onChange={(e) => updateLigne(l.id, { groupe: { ...l.groupe!, base: Math.max(0, Number(e.target.value)) } })}
                          className="input w-20 text-xs"
                        />
                        <span className="text-neutral-400">€</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="w-36 shrink-0 font-medium text-[#171717]">Adulte(s) suppl.</span>
                        <input
                          type="number"
                          min={0}
                          value={l.groupe.extra1}
                          onChange={(e) => updateLigne(l.id, { groupe: { ...l.groupe!, extra1: Math.max(0, Number(e.target.value)) } })}
                          className="input w-16 text-xs"
                        />
                        <span className="text-neutral-400">×</span>
                        <input
                          type="number"
                          min={0}
                          value={l.groupe.prixExtra1}
                          onChange={(e) => updateLigne(l.id, { groupe: { ...l.groupe!, prixExtra1: Math.max(0, Number(e.target.value)) } })}
                          className="input w-20 text-xs"
                        />
                        <span className="text-neutral-500">€ = {eurosVirgule(l.groupe.extra1 * l.groupe.prixExtra1)}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="w-36 shrink-0 font-medium text-[#171717]">Enfant(s) suppl.</span>
                        <input
                          type="number"
                          min={0}
                          value={l.groupe.extraEnfants}
                          onChange={(e) => updateLigne(l.id, { groupe: { ...l.groupe!, extraEnfants: Math.max(0, Number(e.target.value)) } })}
                          className="input w-16 text-xs"
                        />
                        <span className="text-neutral-400">×</span>
                        <input
                          type="number"
                          min={0}
                          value={l.groupe.prixExtraEnfant}
                          onChange={(e) => updateLigne(l.id, { groupe: { ...l.groupe!, prixExtraEnfant: Math.max(0, Number(e.target.value)) } })}
                          className="input w-20 text-xs"
                        />
                        <span className="text-neutral-500">€ = {eurosVirgule(l.groupe.extraEnfants * l.groupe.prixExtraEnfant)}</span>
                      </div>
                    </div>
                  )}

                  {l.vehicules && l.vehicules.length > 0 && (
                    <div className="mt-2 space-y-1 rounded-md bg-[#fafafa] p-2 text-xs">
                      <p className="text-[11px] font-medium text-neutral-500">Véhicules</p>
                      {l.vehicules.map((v, idx) => (
                        <div key={idx} className="flex flex-wrap items-center gap-2">
                          <span className="w-16 shrink-0 font-medium capitalize text-[#171717]">{v.label}</span>
                          <input
                            type="number"
                            min={0}
                            value={v.pu}
                            onChange={(e) =>
                              updateLigne(l.id, {
                                vehicules: l.vehicules!.map((x, i) => (i === idx ? { ...x, pu: Math.max(0, Number(e.target.value)) } : x)),
                              })
                            }
                            className="input w-20 text-xs"
                          />
                          <span className="text-neutral-400">€ ×</span>
                          <input
                            type="number"
                            min={0}
                            value={v.nb}
                            onChange={(e) =>
                              updateLigne(l.id, {
                                vehicules: l.vehicules!.map((x, i) => (i === idx ? { ...x, nb: Math.max(0, Number(e.target.value)) } : x)),
                              })
                            }
                            className="input w-16 text-xs"
                          />
                          <span className="text-neutral-500">= {eurosVirgule(v.pu * v.nb)}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {l.transfertVehicule && (
                    <div className="mt-2 space-y-1 rounded-md bg-[#fafafa] p-2 text-xs">
                      <p className="text-[11px] font-medium text-neutral-500">
                        Véhicule — {nbPersonnes} voyageur(s)
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="shrink-0 font-medium text-[#171717]">{l.transfertVehicule.label}</span>
                        <input
                          type="number"
                          min={0}
                          value={l.transfertVehicule.prix}
                          onChange={(e) =>
                            updateLigne(l.id, {
                              transfertVehicule: { ...l.transfertVehicule!, prix: Math.max(0, Number(e.target.value)) },
                            })
                          }
                          className="input w-20 text-xs"
                        />
                        <span className="text-neutral-400">€</span>
                      </div>
                    </div>
                  )}

                  {!l.vehicules && (
                  <div className="mt-2">
                    <p className="text-[11px] text-neutral-500">Options / suppléments</p>
                    {(l.options || []).map((o) => (
                      <div key={o.id} className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-medium text-[#171717]">{o.nom}</span>
                        <input
                          type="number"
                          min={0}
                          value={o.prix}
                          onChange={(e) => updateOption(l.id, o.id, { prix: Math.max(0, Number(e.target.value)) })}
                          className="input w-20 text-xs"
                        />
                        <span className="text-neutral-400">€</span>
                        {o.mode === "personne" && (
                          <>
                            <span className="text-neutral-400">×</span>
                            <input
                              type="number"
                              min={0}
                              value={o.quantite}
                              onChange={(e) => updateOption(l.id, o.id, { quantite: Math.max(0, Number(e.target.value)) })}
                              className="input w-16 text-xs"
                            />
                            <span className="text-neutral-500">= {eurosVirgule(o.prix * o.quantite)}</span>
                          </>
                        )}
                        <button type="button" onClick={() => removeOption(l.id, o.id)} className="text-red-600">
                          ✕
                        </button>
                      </div>
                    ))}
                    {optionsDisponibles.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {optionsDisponibles.map((co) => (
                          <button
                            key={co.id}
                            type="button"
                            onClick={() => addOption(l.id, co)}
                            className="rounded-full border border-dashed border-neutral-300 px-2.5 py-1 text-[11px] text-neutral-500 hover:border-[#171717] hover:text-[#171717]"
                          >
                            + {co.nom} ({eurosVirgule(co.prix)} {co.mode === "groupe" ? "groupe" : "/pers."})
                          </button>
                        ))}
                      </div>
                    )}
                    {optionsDisponibles.length === 0 && (l.options || []).length === 0 && (
                      <p className="mt-1 text-[11px] text-neutral-400">Aucune option pour cette activité.</p>
                    )}
                  </div>
                  )}

                  <label className="mt-2 block text-[11px] text-neutral-500">
                    Remise (€)
                    <input
                      type="number"
                      min={0}
                      value={l.remise}
                      onChange={(e) => updateLigne(l.id, { remise: Math.max(0, Number(e.target.value)) })}
                      className="input mt-0.5 text-sm"
                    />
                  </label>
                  {l.remise > 0 && (
                    <label className="mt-2 block text-[11px] text-neutral-500">
                      Motif de la remise
                      <input
                        type="text"
                        value={l.remiseLabel}
                        onChange={(e) => updateLigne(l.id, { remiseLabel: e.target.value })}
                        placeholder="geste commercial"
                        className="input mt-0.5 text-sm"
                      />
                    </label>
                  )}
                  </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {lignes.length > 0 && (
        <div className="rounded-md border border-neutral-200 bg-white p-3">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-sm font-medium text-neutral-700">Message à envoyer au client</p>
            <span className="rounded-full bg-[#0F5C56]/10 px-2.5 py-1 text-xs font-medium text-[#0F5C56]">
              Total : {eurosVirgule(totalGeneral)}
            </span>
          </div>
          <div className="mb-2 flex gap-1.5">
            <button
              type="button"
              onClick={() => setModeMessage("simple")}
              className={`rounded-md px-3 py-1 text-xs font-medium ${
                modeMessage === "simple"
                  ? "bg-[#171717] text-white"
                  : "border border-neutral-300 text-neutral-600 hover:bg-[#fafafa]"
              }`}
            >
              Version actuelle
            </button>
            <button
              type="button"
              onClick={() => setModeMessage("detaille")}
              className={`rounded-md px-3 py-1 text-xs font-medium ${
                modeMessage === "detaille"
                  ? "bg-[#171717] text-white"
                  : "border border-neutral-300 text-neutral-600 hover:bg-[#fafafa]"
              }`}
            >
              Programme détaillé
            </button>
          </div>
          <pre className="whitespace-pre-wrap rounded-md bg-[#fafafa] p-3 font-sans text-sm text-[#171717]">
            {texteActif}
          </pre>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={copyTexte}
              className="rounded-md bg-[#C9973E] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90"
            >
              {copied ? "Copié ✓" : "Copier le message"}
            </button>
            <button
              onClick={() => addToClient(false)}
              disabled={saving || !clientId}
              className="rounded-md bg-[#171717] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
            >
              {saving ? "Ajout…" : `Ajouter ${lignes.length} activité(s) au dossier`}
            </button>
            <button
              onClick={() => addToClient(true)}
              disabled={saving || !clientId}
              className="rounded-md border border-[#171717] px-3 py-1.5 text-sm font-medium text-[#171717] hover:bg-[#fafafa] disabled:opacity-50"
            >
              {saving ? "Ajout…" : "Ajouter + générer le devis"}
            </button>
            <button
              onClick={() => {
                setDevisHotel(hotel);
                setDevisDateDebut(dateDebut);
                setDevisDateFin(dateFin);
                setDevisModalOpen(true);
              }}
              disabled={lignes.length === 0}
              className="rounded-md border border-dashed border-[#C9973E] px-3 py-1.5 text-sm font-medium text-[#8B4531] hover:bg-[#fafafa] disabled:opacity-50"
            >
              Générer un devis sans créer de lead
            </button>
          </div>
        </div>
      )}

      {devisModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-lg border border-[#eaeaea] bg-white p-5 shadow-xl">
            <h2 className="font-heading text-base font-semibold text-[#171717]">
              Devis sans créer de lead
            </h2>
            <p className="mt-2 text-xs text-neutral-500">
              Rien n&apos;est conservé dans le CRM après génération — juste de quoi écrire le devis.
            </p>
            <div className="mt-3 space-y-2.5">
              <label className="block text-xs text-neutral-500">
                Nom *
                <input
                  type="text"
                  value={devisNom}
                  onChange={(e) => setDevisNom(e.target.value)}
                  className="input mt-1"
                  placeholder="Nom à afficher sur le devis"
                />
              </label>
              <label className="block text-xs text-neutral-500">
                WhatsApp (optionnel)
                <input
                  type="text"
                  value={devisWhatsapp}
                  onChange={(e) => setDevisWhatsapp(e.target.value)}
                  className="input mt-1"
                />
              </label>
              <label className="block text-xs text-neutral-500">
                Email (optionnel)
                <input
                  type="email"
                  value={devisEmail}
                  onChange={(e) => setDevisEmail(e.target.value)}
                  className="input mt-1"
                />
              </label>
              <label className="block text-xs text-neutral-500">
                Hôtel (optionnel)
                <input
                  type="text"
                  value={devisHotel}
                  onChange={(e) => setDevisHotel(e.target.value)}
                  className="input mt-1"
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block text-xs text-neutral-500">
                  Arrivée (optionnel)
                  <input
                    type="date"
                    value={devisDateDebut}
                    onChange={(e) => setDevisDateDebut(e.target.value)}
                    className="input mt-1"
                  />
                </label>
                <label className="block text-xs text-neutral-500">
                  Départ (optionnel)
                  <input
                    type="date"
                    value={devisDateFin}
                    onChange={(e) => setDevisDateFin(e.target.value)}
                    className="input mt-1"
                  />
                </label>
              </div>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDevisModalOpen(false)}
                className="rounded-md px-3 py-1.5 text-sm text-neutral-500 hover:bg-[#fafafa]"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={devisGenerating}
                onClick={genererDevisSansLead}
                className="rounded-md bg-[#171717] px-3.5 py-1.5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
              >
                {devisGenerating ? "Génération…" : "Générer le devis"}
              </button>
            </div>
          </div>
        </div>
      )}

      {mixQuadBuggyItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-lg border border-[#eaeaea] bg-white p-5 shadow-xl">
            <h2 className="font-heading text-base font-semibold text-[#171717]">Safari Mix Quad/Buggy</h2>
            <p className="mt-2 text-sm text-neutral-600">
              Combien de quads et de buggies le client veut-il ? Chaque véhicule a son propre prix.
            </p>
            <label className="mt-4 block text-xs text-neutral-500">
              Quads ({eurosVirgule(PRIX_QUAD)} chacun)
              <input
                type="number"
                min={0}
                value={nbQuadPopup}
                onChange={(e) => setNbQuadPopup(Math.max(0, Number(e.target.value)))}
                className="input mt-1"
              />
            </label>
            <label className="mt-3 block text-xs text-neutral-500">
              Buggies ({eurosVirgule(PRIX_BUGGY)} chacun)
              <input
                type="number"
                min={0}
                value={nbBuggyPopup}
                onChange={(e) => setNbBuggyPopup(Math.max(0, Number(e.target.value)))}
                className="input mt-1"
              />
            </label>
            <p className="mt-3 text-sm font-medium text-[#0F5C56]">
              Total : {eurosVirgule(nbQuadPopup * PRIX_QUAD + nbBuggyPopup * PRIX_BUGGY)}
            </p>
            <div className="mt-4 flex gap-2">
              <button
                onClick={() => setMixQuadBuggyItem(null)}
                className="flex-1 rounded-md border border-neutral-300 px-3 py-2 text-sm text-neutral-600 hover:bg-[#fafafa]"
              >
                Annuler
              </button>
              <button
                onClick={confirmerMixQuadBuggy}
                className="flex-1 rounded-md bg-[#171717] px-3 py-2 text-sm font-medium text-white hover:opacity-90"
              >
                Ajouter au programme
              </button>
            </div>
          </div>
        </div>
      )}

      {dupCreated && dupMatches.length > 0 && (
        <DuplicateClientModal
          current={dupCreated}
          matches={dupMatches}
          onOpenClient={(id) => {
            setDupMatches([]);
            onOpenClient?.(id);
          }}
          onDeleteClient={async (id) => {
            if (!onDeleteClient) return;
            const deleted = await onDeleteClient(id);
            if (deleted === false) return;
            setDupMatches([]);
            if (id === dupCreated.id) {
              setClientId("");
              setClientQuery("");
            }
          }}
          onKeepBoth={() => setDupMatches([])}
        />
      )}
    </div>
  );
}
