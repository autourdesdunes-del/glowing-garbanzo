import { CatalogueItem, CatalogueJour } from "@/lib/types";
import { agesLabel, isGrandEgyptianMuseum, normalizeJoursDisponibles } from "@/lib/resa";

// Moteur de suggestion du Générateur de programme (GeneratorView.tsx) —
// extrait pour alléger ce fichier, sans changement de comportement.

export function euros(n: number) {
  return (Number(n) || 0).toLocaleString("fr-FR");
}

// Format demandé par Mélanie spécifiquement pour la Rédaction de programme
// (onglet manuel) : "25,00€" — symbole € collé au nombre, toujours 2
// décimales, contrairement à euros() ("25") utilisé par la Génération auto.
export function eurosVirgule(n: number) {
  return `${(Number(n) || 0).toLocaleString("fr-FR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}€`;
}

export function capitalize(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function fmtDDMonth(dateStr: string) {
  if (!dateStr) return "";
  const d = new Date(dateStr + "T00:00:00");
  return `${d.getDate()} ${capitalize(d.toLocaleDateString("fr-FR", { month: "long" }))}`;
}

export function moisLabelFromDates(dates: string[]) {
  // Trié chronologiquement avant de dédupliquer — sinon l'ordre dépendait
  // de l'ordre d'ajout des activités (jamais retrié après une date changée
  // à la main), et le texte envoyé au client pouvait annoncer "Décembre -
  // Novembre" au lieu de "Novembre - Décembre".
  const mois = Array.from(
    new Set(
      dates
        .filter(Boolean)
        .sort()
        .map((d) => capitalize(new Date(d + "T00:00:00").toLocaleDateString("fr-FR", { month: "long" })))
    )
  );
  return mois.join(" - ");
}

const WEEKDAY_FR = ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];

// Même chose que fmtDDMonth, avec le jour de la semaine devant — demandé par
// Mélanie le 2026-09-13 pour la Rédaction de programme, pour que l'employée
// (et le client) voie tout de suite si une date proposée tombe un jour où
// l'activité ne circule pas (ex. minibus Le Caire uniquement mardi/jeudi/
// dimanche) sans avoir à ouvrir un calendrier.
export function fmtDDMonthAvecJour(dateStr: string) {
  if (!dateStr) return "";
  const d = new Date(dateStr + "T00:00:00");
  return `${WEEKDAY_FR[d.getDay()]} ${d.getDate()} ${capitalize(d.toLocaleDateString("fr-FR", { month: "long" }))}`;
}

export function datesInRange(debut: string, fin: string): string[] {
  const dates: string[] = [];
  if (!debut || !fin) return dates;
  const d = new Date(debut + "T00:00:00");
  const end = new Date(fin + "T00:00:00");
  while (d <= end) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    dates.push(`${y}-${m}-${day}`);
    d.setDate(d.getDate() + 1);
  }
  return dates;
}

// Âges libres saisis par l'employée ou déduits de Kommo (ex. "6, 9 et 14
// ans") — on n'en tire que les nombres, jamais de logique métier plus fine
// (aucun champ structuré d'âge minimum n'existe sur le catalogue).
export function extractAges(text: string): number[] {
  const matches = text.match(/\d{1,2}/g);
  return matches ? matches.map(Number) : [];
}

// Aucun champ structuré de durée n'existe sur le catalogue ("duree" vaut
// juste "Plusieurs jours") — le nombre de jours est toujours écrit dans le
// nom ("5 jours et 4 nuits", ou "1 jour visites & 1 jour Montgolfière" =
// 2 jours au total). On additionne toutes les mentions "N jour(s)"
// trouvées ; si aucune n'est trouvée, la durée est jugée trop incertaine
// pour être auto-planifiée (l'activité reste ajoutable à la main).
export function parseDureeJours(nom: string): number | null {
  const matches = nom.match(/(\d+)\s*jours?/gi);
  if (!matches || matches.length === 0) return null;
  const total = matches.reduce((s, m) => s + (parseInt(m, 10) || 0), 0);
  return total > 0 ? total : null;
}

// "Louxor 1 jour (déjà sur place)" veut dire pour un client déjà logé à
// Louxor — proposer ça à un client côté Hurghada (Makadi, Sahl Hasheesh...)
// n'a aucun sens, il lui faut la version "depuis Hurghada" (en mini-bus, en
// voiture privée...) à la place. Retourne la ville concernée, ou null si
// l'activité n'est pas une variante "déjà sur place".
export function dejaSurPlaceVille(nom: string): string | null {
  const m = nom.match(/^(.+?)\s+\d.*\(déjà sur place\)/i);
  return m ? m[1].trim() : null;
}

// Même logique que dejaSurPlaceVille pour l'autre tournure catalogue
// ("Louxor 2 jours Montgolfière (depuis Louxor et transfert vers
// Hurghada)") : le circuit part physiquement de cette ville-là, il ne
// convient qu'à un client déjà sur place. Sans ce filtre, un client basé à
// Hurghada se voyait proposer un aller simple depuis Louxor.
export function departDepuisVille(nom: string): string | null {
  const m = nom.match(/\(depuis\s+(.+?)\s+et\s+transfert\s+vers/i);
  return m ? m[1].trim() : null;
}

// Pour varier le programme plutôt que d'enchaîner deux journées "mer"
// (îles, plongée, catamaran...) ou deux journées "désert" (quad, buggy,
// safari...) d'affilée — seuls ces deux tags catalogue sont assez fiables
// pour ranger une activité dans l'une ou l'autre catégorie ; le reste
// (culture, transferts, spa...) n'entre pas dans cette logique.
export function categorieMerDesert(item: CatalogueItem): "mer" | "desert" | null {
  const tags = item.tags || [];
  if (tags.includes("Activités en mer")) return "mer";
  if (tags.includes("Activités désert")) return "desert";
  return null;
}

// Tags qui désignent une destination/un grand thème de séjour plutôt qu'un
// simple type d'activité — une fois couverts par une activité choisie (en
// particulier un séjour multi-jours), on ne repropose pas une deuxième
// activité sur la même destination (ex. une croisière Louxor-Assouan couvre
// déjà Louxor, inutile de reproposer du Louxor à côté).
const DESTINATION_TAGS = new Set([
  "Louxor",
  "Assouan",
  "Assouan & Abu Simbel",
  "Le Caire",
  "Siwa",
  "Croisière",
  "Marsa Alam",
  "Circuits",
]);

// "Le Caire et/ou Louxor" dans un résumé Kommo peut vouloir dire deux
// choses très différentes pour le programme : des excursions à la journée
// depuis Hurghada, ou un circuit multi-villes (vol vers Le Caire, tournée
// Caire/Louxor). Rien dans les envies ne permet de trancher, et proposer
// l'un plutôt que l'autre au hasard serait faux une fois sur deux — on
// détecte le cas et on laisse l'employée choisir (cf. popupAmbiguite dans
// le composant) plutôt que de deviner.
export function detecterAmbiguiteCircuit(
  catalogue: CatalogueItem[],
  interets: string
): { villes: string[] } | null {
  const texte = interets.toLowerCase();
  if (!/caire/.test(texte) || !/louxor/.test(texte)) return null;
  const circuitExiste = catalogue.some(
    (a) =>
      a.valide &&
      a.categorie === "Séjour multi-jours" &&
      (a.tags || []).includes("Circuits") &&
      /caire/i.test(a.nom) &&
      /louxor/i.test(a.nom)
  );
  return circuitExiste ? { villes: ["Le Caire", "Louxor"] } : null;
}

let ligneSeq = 0;
export function nextLigneId(): string {
  ligneSeq += 1;
  return `l${ligneSeq}`;
}

// Option/supplément ajouté à une ligne de la Rédaction de programme (ex.
// Montgolfière, 2ème île, Privatif) — même vocabulaire que CatalogueOption/
// ReservationOption (src/lib/types.ts), mais en mémoire seulement tant que
// le devis n'est pas ajouté au dossier. mode "personne" : prix × quantite
// (nombre de participants concernés, pas forcément tout le groupe — ex. un
// supplément solo) ; mode "groupe" : prix fixe, quantite ignorée.
export type LigneOption = {
  id: string;
  nom: string;
  prix: number;
  mode: "personne" | "groupe";
  quantite: number;
};

// Une tranche tarifaire du catalogue (adulte / enfant / enfant 3 ans /
// bébé) appliquée à une ligne — remplace prixParPersonne × nbPersonnes
// quand le groupe mélange plusieurs tranches d'âge à des prix différents.
// `label` reprend le texte "_age" du catalogue (ex. "4 à 10 ans") pour que
// le message envoyé au client précise à qui s'applique chaque prix.
export type RepartitionLigne = {
  // "accompagnateur" : quelqu'un présent mais qui ne participe pas
  // (plongée, quad...) — jamais déduit des adultes/enfants du séjour,
  // toujours ajouté au cas par cas (même règle que participants_accompagnateurs
  // dans resa.ts).
  tranche: "adulte" | "enfant" | "enfant_3ans" | "bebe" | "accompagnateur";
  label: string;
  pu: number;
  nb: number;
};

// Forfait "groupe" (tarif_mode catalogue = "groupe" — speedboat privé,
// yacht...) : le prix n'est pas par personne mais un forfait de base pour
// basePax personnes, plus un tarif par adulte et par enfant supplémentaire —
// même modèle que resaBrutMontant (src/lib/resa.ts) pour qu'une activité
// ajoutée ici se facture pareil qu'ailleurs dans l'app. pu_adulte du
// catalogue vaut toujours 0 dans ce mode, il ne doit jamais servir de prix.
export type GroupeLigne = {
  base: number;
  basePax: number;
  extra1: number;
  prixExtra1: number;
  extraEnfants: number;
  prixExtraEnfant: number;
};

// Composition libre par unité (ex. "Safari Mix Quad/Buggy" : prix au
// véhicule choisi, pas de forfait de base ni de prix par personne — un cas
// catalogue unique qui ne rentre dans aucun des deux modèles ci-dessus).
export type VehiculeLigne = {
  label: string;
  pu: number;
  nb: number;
};

export type TransfertVehiculeLigne = { label: string; prix: number };

export type Ligne = {
  id: string;
  catalogueItemId: string;
  nom: string;
  date: string;
  // Date de fin, uniquement pour une activité sur plusieurs jours (croisière,
  // Louxor/Le Caire 2 jours, Siwa...) — "" ou égale à `date` pour une
  // activité d'un seul jour (rien de spécial à afficher).
  dateFin?: string;
  prixParPersonne: number;
  nbPersonnes: number;
  remise: number;
  remiseLabel: string;
  taxeTransfert: number;
  // Optionnel : la Génération auto (GeneratorView/suggererProgramme) ne
  // gère pas les options et ne remplit jamais ce champ, seule la Rédaction
  // manuelle (RedactionProgramView) le fait.
  options?: LigneOption[];
  // Optionnel, même limitation : présent seulement quand la Rédaction a
  // dû répartir des enfants sur plusieurs tranches de prix (cf.
  // repartirAgesEnfants) — remplace alors prixParPersonne/nbPersonnes pour
  // le calcul du total et l'affichage dans le message.
  repartition?: RepartitionLigne[];
  // Créneau (Matin / Après-midi / Coucher de soleil) — obligatoire côté
  // Rédaction quand l'activité a "Créneau (matin / après-midi / coucher de
  // soleil)" dans champs_requis_liste (même règle que AddActivityWizard) :
  // une activité de demi-journée sans créneau précisé peut se réserver deux
  // fois le même jour sans que personne ne s'en aperçoive. "" tant que non
  // choisi ; undefined si l'activité ne le demande pas du tout.
  creneau?: string;
  // Site visité au Caire (musée / Saqqarah / citadelle / Grand Egyptian
  // Museum / souk) — obligatoire côté Rédaction quand l'activité a
  // CHAMP_SITE_VISITE_CAIRE dans champs_requis_liste (même champ que
  // AddActivityWizard pour une vraie réservation). Choisir le Grand
  // Egyptian Museum applique le même supplément qu'ailleurs dans l'app (voir
  // ligneSupplementGEM) — jusqu'ici ce choix (et son supplément) était
  // tout simplement absent de la Rédaction, impossible à cocher pour "Le
  // Caire en avion"/"Le Caire en voiture privée", demande de Mélanie,
  // 2026-11-30. "" tant que non choisi ; undefined si l'activité ne le
  // demande pas du tout.
  siteCaire?: string;
  // Présent uniquement pour une activité au tarif_mode catalogue "groupe" —
  // remplace prixParPersonne/nbPersonnes ET repartition (les deux modèles
  // sont mutuellement exclusifs, une activité catalogue est soit "personne"
  // soit "groupe", jamais les deux).
  groupe?: GroupeLigne;
  // Composition par unité (ex. Safari Mix Quad/Buggy) — remplace
  // prixParPersonne/nbPersonnes ET repartition ET groupe, mêmes règles de
  // mutuelle exclusivité.
  vehicules?: VehiculeLigne[];
  // Transfert à tarif par véhicule (voiture jusqu'à 3 personnes / van
  // au-delà) — remplace groupe/repartition/prixParPersonne. Un transfert ne
  // se facture jamais "forfait + personne supplémentaire" : on paie un
  // véhicule, et c'est le nombre de voyageurs qui décide lequel. Le libellé
  // et le prix viennent des "Tarifs de transfert par zone" de la fiche
  // catalogue, jamais d'un calcul.
  transfertVehicule?: TransfertVehiculeLigne;
  // Ligne spéciale "Taxe de transfert seule" (RedactionProgramView) — pas
  // une vraie activité catalogue : seul le montant de taxeTransfert compte,
  // jamais de "X€ par personne" ni de ligne "+ Taxe de transfert" en plus
  // (qui doublonnerait le même montant dans le message).
  estTaxeSeule?: boolean;
};

export function optionsTotal(l: Ligne): number {
  return (l.options || []).reduce(
    (s, o) => s + (Number(o.prix) || 0) * (o.mode === "personne" ? Number(o.quantite) || 0 : 1),
    0
  );
}

export function groupeBase(g: GroupeLigne): number {
  return g.base + g.extra1 * g.prixExtra1 + g.extraEnfants * g.prixExtraEnfant;
}

export function ligneBase(l: Ligne): number {
  if (l.estTaxeSeule) return 0;
  if (l.vehicules && l.vehicules.length > 0) return l.vehicules.reduce((s, v) => s + v.pu * v.nb, 0);
  if (l.transfertVehicule) return l.transfertVehicule.prix;
  if (l.groupe) return groupeBase(l.groupe);
  if (l.repartition && l.repartition.length > 0) {
    return l.repartition.reduce((s, r) => s + r.pu * r.nb, 0);
  }
  return l.prixParPersonne * l.nbPersonnes;
}

// Détail (adultes/enfants) du supplément GEM d'une ligne — base commune à
// ligneSupplementGEM (le total) et supplementGEMLignes (le détail affiché
// dans le message, "20,00€ x 2 adulte(s)" plutôt qu'un total brut qui ne
// disait pas le prix par personne, demande de Mélanie, 2026-11-30).
function supplementGEMDetail(l: Ligne): { nbAd: number; nbEnf: number } | null {
  if (!isGrandEgyptianMuseum(l.siteCaire || "")) return null;
  if (l.repartition && l.repartition.length > 0) {
    const nbAd = l.repartition.filter((r) => r.tranche === "adulte").reduce((s, r) => s + r.nb, 0);
    const nbEnf = l.repartition.filter((r) => r.tranche === "enfant").reduce((s, r) => s + r.nb, 0);
    return { nbAd, nbEnf };
  }
  return { nbAd: l.nbPersonnes || 0, nbEnf: 0 };
}

// Même supplément que isGrandEgyptianMuseum/resaBrutMontant (resa.ts) :
// +20€/adulte +10€/enfant, gratuit pour les moins de 3 ans. Une ligne avec
// répartition (tranches d'âge connues) ne compte que les tranches "adulte"
// et "enfant" ; sans répartition (prix/personne à plat, cas le plus courant
// pour "Le Caire en avion"/"en voiture privée" en Rédaction), toutes les
// personnes de la ligne sont comptées comme adultes faute de détail d'âge —
// best-effort, comme le reste de la Rédaction (cf. parseTrancheAge).
export function ligneSupplementGEM(l: Ligne): number {
  const d = supplementGEMDetail(l);
  if (!d) return 0;
  return d.nbAd * 20 + d.nbEnf * 10;
}

// Lignes de message pour le supplément GEM — une ligne par tranche
// (adulte/enfant) avec le prix unitaire affiché, plutôt qu'un seul total
// brut qui ne disait pas le montant par personne (vécu : "+ Supplément
// Grand Egyptian Museum : 40,00€" pour 2 adultes, pas clair que c'est
// 20€/personne — demande de Mélanie, 2026-11-30).
function supplementGEMLignes(l: Ligne): string[] {
  const d = supplementGEMDetail(l);
  if (!d) return [];
  const parts: string[] = [];
  if (d.nbAd > 0) {
    parts.push(
      `+ Supplément Grand Egyptian Museum : ${eurosVirgule(20)} par adulte (x${d.nbAd}) = ${eurosVirgule(d.nbAd * 20)}`
    );
  }
  if (d.nbEnf > 0) {
    parts.push(
      `+ Supplément Grand Egyptian Museum : ${eurosVirgule(10)} par enfant (x${d.nbEnf}) = ${eurosVirgule(d.nbEnf * 10)}`
    );
  }
  return parts;
}

export function ligneTotal(l: Ligne): number {
  return Math.max(
    ligneBase(l) - (l.remise || 0) + (l.taxeTransfert || 0) + optionsTotal(l) + ligneSupplementGEM(l),
    0
  );
}

// Découpe un texte libre "_age" du catalogue (ex. "4 à 10 ans", "0 à 3 ans",
// "11 ans et +") en tranche [min, max] — best-effort seulement : ces champs
// sont du texte libre saisi par Direction, aucun champ numérique structuré
// n'existe sur le catalogue pour les tranches d'âge (vérifié le
// 2026-09-13). Retourne null si rien d'exploitable n'est trouvé, auquel cas
// l'employée reste seule juge (comme aujourd'hui pour tout le reste de
// l'app) plutôt que de risquer un mauvais classement silencieux.
export function parseTrancheAge(texte: string): { min: number; max: number } | null {
  if (!texte) return null;
  const nums = (texte.match(/\d{1,3}/g) || []).map(Number);
  if (nums.length === 0) return null;
  // "moins de 6 ans" exclut strictement 6 (contrairement à "0 à 6 ans" qui
  // l'inclut) — vérifié sur le catalogue réel ("INTERDIT AUX ENFANTS DE
  // MOINS DE 6 ANS" doit laisser un enfant de 6 ans participer).
  if (/moins\s+de/i.test(texte) && nums.length >= 1) {
    return { min: 0, max: Math.max(0, nums[0] - 1) };
  }
  if (nums.length === 1) {
    // "11 ans et +" / "ou plus" / "à partir de 10 ans" : borne basse
    // seulement. Sinon un seul nombre veut dire une borne haute (repli,
    // rare en pratique — la plupart des tranches réelles du catalogue
    // donnent les deux bornes).
    if (/\+|et\s+plus|ou\s+plus|(?:à|a)\s+partir\s+de/i.test(texte)) return { min: nums[0], max: 999 };
    return { min: 0, max: nums[0] };
  }
  return { min: Math.min(...nums), max: Math.max(...nums) };
}

// Une tranche "interdit" (ou "à partir de X ans" utilisé seul, sans aucun
// tarif réduit sur la fiche — ça ne veut jamais dire "gratuit à partir de
// X ans", juste "pas autorisé avant") — jamais transformée en un prix : ni
// gratuit, ni plein tarif, l'âge est simplement exclu du calcul.
export function detecterTrancheInterdite(texte: string): { min: number; max: number } | null {
  if (!texte) return null;
  if (/interdit/i.test(texte)) return parseTrancheAge(texte);
  const range = parseTrancheAge(texte);
  if (range && range.max >= 900 && range.min > 0) return { min: 0, max: range.min - 1 };
  return null;
}

// Répartit une liste d'âges d'enfants sur les tranches tarifaires
// distinctes d'une activité (bébé / enfant 3 ans / enfant), du prix le plus
// spécifique au plus générique — un âge qui ne matche aucune tranche
// connue (texte "_age" absent ou pas de nombre dedans) retombe sur le tarif
// enfant générique plutôt que de disparaître du calcul (jamais 0€
// silencieux). N'est appelé que si l'activité distingue vraiment ses prix
// (cf. RedactionProgramView) ; les adultes ne sont jamais dans cette liste,
// leur tranche est ajoutée séparément par l'appelant.
export type RepartitionAgesResultat = {
  tranches: RepartitionLigne[];
  // Âges qu'aucune tranche ne doit facturer parce que le catalogue
  // l'interdit explicitement (ex. "INTERDIT AUX ENFANTS DE MOINS DE 6
  // ANS" sur pu_bebe_age/pu_enfant_age, ou "À PARTIR DE 10 ANS" sans
  // aucun tarif réduit sur la fiche) — jamais un prix inventé (ni
  // gratuit, ni plein tarif) pour un participant qui ne peut de toute
  // façon pas faire l'activité ; à l'employée de trancher (retirer
  // l'enfant, alternative, prévenir le client).
  agesInterdits: number[];
  // Nombre d'enfants à ajouter au compte adulte plutôt qu'à une tranche
  // enfant : certaines fiches (spa/massage) n'ont tout simplement aucun
  // tarif enfant (pu_enfant = 0, pas une réduction) — au-delà de l'âge
  // minimum autorisé, l'enfant paie comme un adulte, jamais 0€ par défaut.
  commeAdulte: number;
};

export function repartirAgesEnfants(item: CatalogueItem, ages: number[]): RepartitionAgesResultat {
  const bebeAgeTexte = item.pu_bebe_age || "";
  const enfantAgeTexte = item.pu_enfant_age || "";
  // pu_bebe_age porte l'info même quand pu_bebe vaut 0 — un tarif "bébé"
  // gratuit (0 à 3 ans", "0 à 5 ans (gratuit)") est un vrai prix (zéro),
  // pas une absence de tranche ; ne jamais l'ignorer juste parce que le
  // montant est nul (bug corrigé le 2026-09-14 : un enfant de 3 ans
  // facturé au plein tarif enfant sur des activités où il devrait être
  // gratuit).
  const bebeInterditRange = detecterTrancheInterdite(bebeAgeTexte);
  const enfantInterditRange = detecterTrancheInterdite(enfantAgeTexte);
  // Un texte "interdit" ou "à partir de X" ne décrit jamais un vrai palier
  // de prix (jamais "gratuit à partir de X ans") — seulement utilisé
  // ci-dessus pour exclure, jamais pour construire une tranche bébé.
  const bebeRangeBrut = !bebeInterditRange ? parseTrancheAge(bebeAgeTexte) : null;
  const bebeRange = bebeRangeBrut && bebeRangeBrut.max < 900 ? bebeRangeBrut : null;
  const enfantRange = item.pu_enfant > 0 ? parseTrancheAge(enfantAgeTexte) : null;
  // Tranche libre pour pu_enfant_3ans (demande de Mélanie, 2026-12-18) — ex.
  // "3 à 4 ans" sur Assouan en avion. Vide : repli sur l'ancien comportement
  // ci-dessous ("3 ans ou moins, hors tranche bébé").
  const enfant3Range = item.pu_enfant_3ans > 0 ? parseTrancheAge(item.pu_enfant_3ans_age) : null;
  const compteurs: Record<"enfant_3ans" | "bebe" | "enfant", number> = { enfant_3ans: 0, bebe: 0, enfant: 0 };
  const agesInterdits: number[] = [];
  let commeAdulte = 0;
  ages.forEach((age) => {
    if (bebeInterditRange && age >= bebeInterditRange.min && age <= bebeInterditRange.max) {
      agesInterdits.push(age);
    } else if (enfantInterditRange && age >= enfantInterditRange.min && age <= enfantInterditRange.max) {
      agesInterdits.push(age);
    } else if (bebeRange && age >= bebeRange.min && age <= bebeRange.max) {
      compteurs.bebe += 1;
    } else if (enfant3Range && age >= enfant3Range.min && age <= enfant3Range.max) {
      compteurs.enfant_3ans += 1;
    } else if (!enfant3Range && item.pu_enfant_3ans > 0 && !enfantRange && age <= 3) {
      // Pas de tranche libre renseignée (pu_enfant_3ans_age vide) — repli
      // historique : un enfant de 3 ans ou moins qui ne matche pas déjà la
      // tranche bébé.
      compteurs.enfant_3ans += 1;
    } else if (!enfant3Range && enfantRange && (age < enfantRange.min || age > enfantRange.max) && item.pu_enfant_3ans > 0 && age <= 3) {
      compteurs.enfant_3ans += 1;
    } else if (item.pu_enfant > 0) {
      compteurs.enfant += 1;
    } else {
      // Aucun tarif enfant du tout sur cette fiche (spa/massage...) : pas
      // une réduction à 0€, juste une activité qui ne distingue pas les
      // enfants — facturé comme un adulte normal.
      commeAdulte += 1;
    }
  });
  const tranches: RepartitionLigne[] = [];
  if (compteurs.bebe > 0) tranches.push({ tranche: "bebe", label: bebeAgeTexte || "Bébé", pu: item.pu_bebe, nb: compteurs.bebe });
  if (compteurs.enfant_3ans > 0)
    tranches.push({
      tranche: "enfant_3ans",
      label: item.pu_enfant_3ans_age ? `Enfant ${item.pu_enfant_3ans_age}` : "Enfant 3 ans",
      pu: item.pu_enfant_3ans,
      nb: compteurs.enfant_3ans,
    });
  if (compteurs.enfant > 0)
    tranches.push({ tranche: "enfant", label: enfantAgeTexte || "Enfant", pu: item.pu_enfant, nb: compteurs.enfant });
  return { tranches, agesInterdits, commeAdulte };
}

// Propose la première date libre du séjour pour cette activité — respecte
// ses jours de disponibilité catalogue (ex. minibus Le Caire uniquement
// mardi/jeudi/dimanche) et évite les dates déjà prises par une autre ligne
// du programme. Ne devine rien de plus : pas de gestion de durée multi-jours
// ni d'alternance mer/désert ici (contrairement à suggererProgramme, pensé
// pour la génération auto complète) — la Rédaction reste un ajout manuel
// activité par activité, juste débarrassé du calcul de date à la main.
// Retourne "" si le séjour n'est pas connu ou si aucune date ne convient
// (l'employée choisit alors elle-même).
// `joursCandidats` porte déjà les seules dates éligibles (l'appelant y a
// retiré le premier/dernier jour du séjour avant d'appeler — cf.
// RedactionProgramView, ce sont presque toujours les vraies dates d'arrivée
// et de départ du client, pas des jours d'excursion) ; reste une liste de
// dates calendaires consécutives pour que dureeJours (croisière, Louxor 2
// jours...) réserve un vrai bloc de jours qui se suivent, pas des dates
// éparses.
export function suggererDateLigne(
  item: CatalogueItem,
  joursCandidats: string[],
  datesDejaUtilisees: Set<string>,
  dureeJours: number = 1
): { debut: string; fin: string } | null {
  if (joursCandidats.length === 0 || dureeJours < 1) return null;
  const joursItem = normalizeJoursDisponibles(item.jours_disponibles);
  const contrainte = joursItem.length > 0 && joursItem.length < 7;
  for (let idx = 0; idx + dureeJours <= joursCandidats.length; idx++) {
    // La contrainte de jour ("Lundi, Samedi"...) porte sur le jour de
    // DÉPART uniquement — une croisière de 5 jours ne peut évidemment pas
    // tomber un lundi ET un samedi à la fois pour chacun de ses 5 jours ;
    // même règle que trouverDateLibre dans suggererProgramme.
    if (contrainte && !joursItem.includes(WEEKDAY_FR[new Date(joursCandidats[idx] + "T00:00:00").getDay()])) {
      continue;
    }
    let ok = true;
    for (let k = 0; k < dureeJours; k++) {
      const d = joursCandidats[idx + k];
      if (datesDejaUtilisees.has(d)) {
        ok = false;
        break;
      }
    }
    if (ok) return { debut: joursCandidats[idx], fin: joursCandidats[idx + dureeJours - 1] };
  }
  return null;
}

// Une activité "Séjour multi-jours" (croisière, circuit, Le Caire/Louxor
// 2 jours, Siwa...) qui part déjà d'une autre ville que Hurghada — ou qui
// est de toute façon prise en charge par son propre transfert dédié —
// n'a jamais besoin de la petite taxe de transfert hôtel↔point de
// rendez-vous côté Hurghada. Ne l'exclut jamais pour une excursion qui
// part bien de Hurghada (ex. "Louxor 2 jours Montgolfière (aller-retour
// Hurghada)"), où la taxe s'applique normalement.
export function excluTaxeTransfertHurghada(item: CatalogueItem): boolean {
  const nom = item.nom || "";
  // Le transfert catalogue EST déjà le trajet facturé — jamais de taxe de
  // pickup Hurghada en plus par-dessus.
  if (item.categorie === "Transfert") return true;
  if (/déjà sur place/i.test(nom)) return true;
  if (/croisière/i.test(nom)) return true;
  if ((item.tags || []).includes("Siwa")) return true;
  if ((item.tags || []).includes("Circuits")) return true;
  // "(depuis Louxor et transfert vers Hurghada)" : départ précis annoncé
  // avant tout retour éventuel vers Hurghada — priorité sur le motif plus
  // large ci-dessous qui capturerait sinon toute la fin de la parenthèse.
  const departPuisRetour = nom.match(/\(depuis\s+(.+?)\s+et\s+transfert\s+vers/i);
  const departSeul = nom.match(/\(depuis\s+([^)]+)\)/i);
  const ville = departPuisRetour?.[1] || departSeul?.[1] || "";
  return !!ville && !/hurghada/i.test(ville);
}

// Construit le message texte envoyé au client tel quel (copié-collé
// WhatsApp) — le format a été fourni par Mélanie et ne doit pas être
// réinterprété : "📍date / nom / prix par personne (N) / [remise] /
// ➡️Total". Un seul bloc par activité, dans l'ordre chronologique.
// Quand la date précise d'une ligne n'est pas connue (pas de dates de
// séjour saisies), "Date à définir" ne dit rien à l'employée sur l'ordre
// ni la contrainte de jour de l'activité — "Jour N" (sa position dans le
// programme) suivi de sa disponibilité catalogue (tous les jours, ou
// seulement certains) est plus exploitable pour caler ensuite les vraies
// dates.
function libelleJourIndefini(item: CatalogueItem | undefined, n: number): string {
  const jours = item ? normalizeJoursDisponibles(item.jours_disponibles) : [];
  // Certaines fiches catalogue listent les 7 jours au lieu de laisser le
  // champ vide — ça veut dire la même chose ("tous les jours"), pas la
  // peine d'énumérer.
  const dispo = jours.length === 0 || jours.length >= 7 ? "tous les jours" : `uniquement ${jours.join(", ")}`;
  return `Jour ${n} (${dispo})`;
}

export function buildProgrammeText(
  moisLabel: string,
  nbPersonnes: number,
  hotel: string,
  lignes: Ligne[],
  catalogue: CatalogueItem[]
) {
  const parts: string[] = [];
  parts.push("Voici ce que nous pouvons vous proposer si vous souhaitez réaliser ces activités :");
  parts.push("");
  parts.push(`Séjour ${moisLabel || "—"} :`);
  parts.push(`${nbPersonnes} personnes`);
  if (hotel) parts.push(hotel);

  const sorted = [...lignes]
    .filter((l) => l.nom.trim())
    .sort((a, b) => (a.date || "9999-99-99").localeCompare(b.date || "9999-99-99"));

  let jourIndefiniCompteur = 0;
  sorted.forEach((l) => {
    const total = Math.max(l.prixParPersonne * l.nbPersonnes - (l.remise || 0) + (l.taxeTransfert || 0), 0);
    parts.push("");
    if (l.date) {
      parts.push(`📍${fmtDDMonth(l.date)}`);
    } else {
      jourIndefiniCompteur += 1;
      const item = catalogue.find((a) => a.id === l.catalogueItemId);
      parts.push(`📍${libelleJourIndefini(item, jourIndefiniCompteur)}`);
    }
    parts.push(l.nom);
    parts.push(`${euros(l.prixParPersonne)} euros par personne (${l.nbPersonnes})`);
    if (l.remise > 0) parts.push(`Remise -${euros(l.remise)} euros (${l.remiseLabel || "geste commercial"})`);
    if (l.taxeTransfert > 0) parts.push(`+ Taxe de transfert : ${euros(l.taxeTransfert)} euros`);
    parts.push(`➡️Total : ${euros(total)} euros`);
  });

  return parts.join("\n");
}

// Message de la Rédaction de programme (onglet manuel, RedactionProgramView)
// — format donné explicitement par Mélanie le 2026-09-13, distinct de
// buildProgrammeText (onglet Génération auto) : en-tête différent, "X
// adultes[, Y enfants]" au lieu de "X personnes", "hôtel : X" avec préfixe,
// et eurosVirgule ("25,00€") au lieu de euros ("25 euros"). Même logique de
// tri chronologique et de libellé "Jour N" quand la date d'une ligne est
// inconnue (cf. buildProgrammeText).
// Titre d'une ligne ("→ Nom (créneau)" ou "→ Nom (site du Caire)") — factorisé
// pour être identique entre la version courte (buildRedactionText) et la
// version détaillée (buildRedactionTextDetaille).
function ligneTitre(l: Ligne): string {
  return l.creneau ? `${l.nom} (${l.creneau})` : l.siteCaire ? `${l.nom} (${l.siteCaire})` : l.nom;
}

// Bloc prix d'une ligne (par personne / par tranche d'âge / forfait groupe /
// véhicules, supplément GEM, options, remise, taxe de transfert, total) —
// identique entre les deux versions du message, factorisé pour ne jamais
// diverger entre elles (une seule logique de calcul/affichage à maintenir).
function lignePriceLines(l: Ligne, villeClient: string): string[] {
  const parts: string[] = [];
  if (l.estTaxeSeule) {
    // Rien de plus : le total en bas suffit, pas de "X€ par personne" ni
    // de ligne "+ Taxe de transfert" qui doublonnerait le même montant.
  } else if (l.vehicules && l.vehicules.length > 0) {
    l.vehicules
      .filter((v) => v.nb > 0)
      .forEach((v) => {
        parts.push(`${eurosVirgule(v.pu)} par ${v.label} (x${v.nb})`);
      });
  } else if (l.transfertVehicule) {
    parts.push(`${l.transfertVehicule.label} : ${eurosVirgule(l.transfertVehicule.prix)}`);
  } else if (l.groupe) {
    parts.push(`Forfait de base (${l.groupe.basePax} pers.) : ${eurosVirgule(l.groupe.base)}`);
    if (l.groupe.extra1 > 0) {
      parts.push(
        `+ ${eurosVirgule(l.groupe.prixExtra1)} x ${l.groupe.extra1} pers. supp. = ${eurosVirgule(l.groupe.extra1 * l.groupe.prixExtra1)}`
      );
    }
    if (l.groupe.extraEnfants > 0) {
      parts.push(
        `+ ${eurosVirgule(l.groupe.prixExtraEnfant)} x ${l.groupe.extraEnfants} enfant(s) supp. = ${eurosVirgule(l.groupe.extraEnfants * l.groupe.prixExtraEnfant)}`
      );
    }
  } else if (l.repartition && l.repartition.length > 0) {
    // Nom générique de la tranche (pas le libellé "_age" du catalogue,
    // ex. "4 à 10 ans") : les âges précis sont déjà donnés une seule fois
    // dans l'en-tête du séjour — les répéter à chaque activité (et avec
    // des bornes différentes d'une activité à l'autre pour les mêmes
    // enfants) prêtait à confusion plutôt que d'aider.
    const NOM_TRANCHE: Record<RepartitionLigne["tranche"], string> = {
      adulte: "adulte",
      enfant: "enfant",
      enfant_3ans: "enfant 3 ans",
      bebe: "bébé",
      accompagnateur: "accompagnateur",
    };
    // Une tranche à 0 (ex. accompagnateur ajouté puis retiré en repassant
    // son compteur à 0 plutôt que via le ✕) ne doit jamais apparaître
    // dans le message — rien à facturer, rien à écrire.
    l.repartition
      .filter((r) => r.nb > 0)
      .forEach((r) => {
        parts.push(`${eurosVirgule(r.pu)} par ${NOM_TRANCHE[r.tranche]} (x${r.nb})`);
      });
  } else {
    parts.push(`${eurosVirgule(l.prixParPersonne)} par personne`);
  }
  parts.push(...supplementGEMLignes(l));
  (l.options || []).forEach((o) => {
    if (o.mode === "personne") {
      parts.push(`+ ${o.nom} : ${eurosVirgule(o.prix)} x ${o.quantite} = ${eurosVirgule(o.prix * o.quantite)}`);
    } else {
      parts.push(`+ ${o.nom} : ${eurosVirgule(o.prix)}`);
    }
  });
  if (l.remise > 0) parts.push(`Remise -${eurosVirgule(l.remise)} (${l.remiseLabel || "geste commercial"})`);
  if (l.taxeTransfert > 0 && !l.estTaxeSeule) {
    parts.push(`Taxe de transfert${villeClient ? ` ${villeClient}` : ""} : ${eurosVirgule(l.taxeTransfert)}`);
  }
  parts.push(`➡️ Total : ${eurosVirgule(ligneTotal(l))}`);
  return parts;
}

// En-tête commun aux deux versions du message (titre séjour, nb de
// personnes, hôtel) — factorisé pour ne jamais diverger entre elles.
function enteteSejour(moisLabel: string, nbAdultes: number, nbEnfants: number, hotel: string, agesEnfants: string) {
  const parts: string[] = [];
  parts.push("Voici le programme de visite que nous pouvons vous proposer :");
  parts.push("");
  parts.push(`Séjour ${moisLabel || "—"} :`);
  const personnesLabel =
    `${nbAdultes} adulte${nbAdultes > 1 ? "s" : ""}` +
    (nbEnfants > 0 ? `, ${nbEnfants} enfant${nbEnfants > 1 ? "s" : ""}${agesLabel(agesEnfants)}` : "");
  parts.push(personnesLabel);
  if (hotel) parts.push(`hôtel : ${hotel}`);
  return parts;
}

// Trie les lignes par date, pour les deux versions du message.
export function lignesTriees(lignes: Ligne[]): Ligne[] {
  return [...lignes]
    .filter((l) => l.nom.trim())
    .sort((a, b) => (a.date || "9999-99-99").localeCompare(b.date || "9999-99-99"));
}

// Date d'une ligne ("📍Du X au Y" / "📍X" / "📍<jour indéfini>") — factorisé
// pour les deux versions du message.
function ligneDateLabel(l: Ligne, catalogue: CatalogueItem[], jourIndefiniCompteur: number): string {
  if (l.date && l.dateFin && l.dateFin !== l.date) {
    return `📍Du ${fmtDDMonthAvecJour(l.date)} au ${fmtDDMonthAvecJour(l.dateFin)}`;
  }
  if (l.date) return `📍${fmtDDMonthAvecJour(l.date)}`;
  const item = catalogue.find((a) => a.id === l.catalogueItemId);
  return `📍${libelleJourIndefini(item, jourIndefiniCompteur)}`;
}

export function buildRedactionText(
  moisLabel: string,
  nbAdultes: number,
  nbEnfants: number,
  hotel: string,
  lignes: Ligne[],
  catalogue: CatalogueItem[],
  agesEnfants: string = "",
  villeClient: string = ""
) {
  const parts = enteteSejour(moisLabel, nbAdultes, nbEnfants, hotel, agesEnfants);

  const sorted = lignesTriees(lignes);

  let jourIndefiniCompteur = 0;
  sorted.forEach((l) => {
    parts.push("");
    if (!l.date) jourIndefiniCompteur += 1;
    parts.push(ligneDateLabel(l, catalogue, jourIndefiniCompteur));
    parts.push(`→ ${ligneTitre(l)}`);
    parts.push(...lignePriceLines(l, villeClient));
  });

  // Toujours terminer le message par une question ouverte — demandé par
  // Mélanie le 2026-09-13 : le programme est une proposition à ajuster
  // avec le client, pas un devis figé, et une relance sans question
  // ouverte reste souvent sans réponse.
  parts.push("");
  parts.push("Qu'en pensez-vous ?");

  return parts.join("\n");
}

// Déroulé horaire d'une activité catalogue sur une seule journée
// (CatalogueItem.programme) : une ligne par étape, au format
// "HH:MM⎟texte" (horaire précis, transport/logistique) ou "-⎟texte" (élément
// du programme sur place, sans horaire) — les deux séparateurs "⎟"/"⎜"
// cohabitent en base selon qui a saisi, jamais de sens différent entre eux.
// Une ligne avec horaire s'affiche telle quelle ; une ligne "-" s'affiche en
// puce "*texte" — format demandé par Mélanie pour la Rédaction détaillée,
// 2026-11-30.
export function parseProgrammeLignes(programme: string): string[] {
  return (programme || "")
    .split("\n")
    .map((ligne) => ligne.trim())
    .filter(Boolean)
    .map((ligne) => {
      const m = ligne.match(/^([^⎟⎜]*)[⎟⎜](.*)$/);
      if (!m) return ligne;
      const prefixe = m[1].trim();
      const texte = m[2].trim();
      const estHoraire = /^\d{1,2}[:h]\d{2}$/.test(prefixe);
      return estHoraire ? texte : `*${texte}`;
    });
}

// Une excursion à Louxor, Assouan, Le Caire ou Abu Simbel (restaurant local
// en cours de route) n'inclut jamais les boissons au déjeuner, contrairement
// à une sortie en mer (bateau/île, déjà "buffet à volonté"/"illimité" dans
// son propre texte) — sans le préciser, le client pense à tort que c'est
// inclus comme pour le reste du programme. Ajouté automatiquement sur
// chaque ligne "Pause déjeuner"/"Repas du midi" de ces activités, demande de
// Mélanie, 2026-11-30 — jamais à ressaisir à la main dans le catalogue.
export function noteBoissonsNonIncluses(lignes: string[], nomActivite: string): string[] {
  if (!/louxor|assouan|caire|abu simbel/i.test(nomActivite)) return lignes;
  return lignes.map((ligne) => {
    if (!/pause\s*d[ée]jeuner|repas du midi/i.test(ligne)) return ligne;
    if (/boisson/i.test(ligne)) return ligne;
    return `${ligne} (boissons non incluses)`;
  });
}

// Version détaillée du message — même en-tête, même bloc prix que
// buildRedactionText (factorisés via enteteSejour/lignePriceLines pour ne
// jamais diverger), mais insère entre le titre et le prix le déroulé complet
// de l'activité : CatalogueItem.programme pour une activité d'un seul jour,
// ou CatalogueJour (un "Jour N" par ligne de catalogueJours, triées par
// ordre) pour un circuit/activité sur plusieurs jours (ex. Louxor 2 jours
// Montgolfière). Rien à saisir en plus : cette donnée existe déjà sur la
// quasi-totalité du catalogue (programme rempli sur 63/91 items, jours
// détaillés sur les 12 activités multi-jours), demande de Mélanie,
// 2026-11-30.
export function buildRedactionTextDetaille(
  moisLabel: string,
  nbAdultes: number,
  nbEnfants: number,
  hotel: string,
  lignes: Ligne[],
  catalogue: CatalogueItem[],
  catalogueJours: Record<string, CatalogueJour[]>,
  agesEnfants: string = "",
  villeClient: string = ""
) {
  const parts = enteteSejour(moisLabel, nbAdultes, nbEnfants, hotel, agesEnfants);

  const sorted = lignesTriees(lignes);

  let jourIndefiniCompteur = 0;
  sorted.forEach((l) => {
    parts.push("");
    if (!l.date) jourIndefiniCompteur += 1;
    parts.push(ligneDateLabel(l, catalogue, jourIndefiniCompteur));
    parts.push(`→ ${ligneTitre(l)}`);

    const item = catalogue.find((a) => a.id === l.catalogueItemId);
    const estMultiJours = !!(l.date && l.dateFin && l.dateFin !== l.date);
    const jours = item ? [...(catalogueJours[item.id] || [])].sort((a, b) => a.ordre - b.ordre) : [];
    if (estMultiJours && jours.length > 0) {
      jours.forEach((j, i) => {
        parts.push(`Jour ${i + 1}${j.titre ? ` — ${j.titre}` : ""}`);
        noteBoissonsNonIncluses(parseProgrammeLignes(j.description), l.nom).forEach((ligne) => parts.push(ligne));
      });
    } else if (item?.programme?.trim()) {
      noteBoissonsNonIncluses(parseProgrammeLignes(item.programme), l.nom).forEach((ligne) => parts.push(ligne));
    }

    parts.push(...lignePriceLines(l, villeClient));
  });

  parts.push("");
  parts.push("Qu'en pensez-vous ?");

  return parts.join("\n");
}

// Le générateur propose un premier jet de programme à la place de
// l'employée — il ne remplace jamais sa décision finale (tout reste
// modifiable/supprimable avant envoi), mais lui évite de rouvrir le
// catalogue entier à chaque prospect.
export function suggererProgramme({
  catalogue,
  dateDebut,
  dateFin,
  nbAdultes,
  nbEnfants,
  agesEnfants,
  interets,
  activitesAEviter,
  villeClient,
  taxeTransfertMontant,
  preferenceCircuit,
}: {
  catalogue: CatalogueItem[];
  dateDebut: string;
  dateFin: string;
  nbAdultes: number;
  nbEnfants: number;
  agesEnfants: string;
  interets: string;
  activitesAEviter: string;
  villeClient: string;
  taxeTransfertMontant: number;
  // Résolution de l'ambiguïté Caire/Louxor (cf. detecterAmbiguiteCircuit) —
  // null tant que l'employée n'a pas répondu au popup.
  preferenceCircuit: "excursions" | "circuit" | null;
}): { lignes: Ligne[]; activitesTarifGroupeIgnorees: string[] } {
  const nbPersonnes = nbAdultes + nbEnfants;
  const ages = extractAges(agesEnfants);
  const hasAdos = ages.some((a) => a >= 12 && a <= 17);
  const hasJeunesEnfants = ages.some((a) => a < 12) || (nbEnfants > 0 && ages.length === 0);

  // Kommo écrit parfois une envie avec une note entre parenthèses ("Caire en
  // avion (GEM)", "Louxor (hésite)") — exiger que le segment entier
  // apparaisse tel quel dans le nom catalogue ratait tout dès qu'il y avait
  // cette annotation. On compare maintenant mot par mot (mots vides
  // ignorés) : le segment matche si tous ses mots significatifs se
  // retrouvent dans le nom/catégorie/tags de l'activité.
  const MOTS_VIDES = new Set([
    "de", "du", "des", "le", "la", "les", "en", "et", "un", "une", "à", "a", "au",
    "aux", "avec", "sur", "pour", "dans", "ou", "d", "l", "the",
    // "nage" n'existe dans le catalogue que sur la variante bassin ("Nage
    // avec les dauphins (en bassin)") — l'exiger empêchait "Maison des
    // dauphins" (milieu naturel) de matcher "nage avec les dauphins", alors
    // que c'est très majoritairement ce que veut dire un prospect qui
    // écrit ça, sauf s'il précise "bassin"/"captivité" (cf. plus bas).
    "nage",
  ]);
  // Un employé (ou Kommo) tape rarement les accents avec constance
  // ("diner" pour "dîner") — sans ça, une envie comme "safari quad avec
  // diner spectacle" ne matchait jamais "Safari quad & dîner spectacle"
  // (le mot "diner" n'existe littéralement nulle part dans le catalogue,
  // seul "dîner" y figure) et se faisait donc ignorer comme mot inconnu.
  const deaccent = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");
  const tokenize = (texte: string): string[] =>
    deaccent(texte)
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, " ")
      .split(/\s+/)
      .map((m) => m.trim())
      // >1 et non >2 : une durée comme "4h" ne fait que 2 caractères mais
      // distingue "Speedboat privé (4h)" de la version journée complète —
      // la perdre revenait à ne plus savoir laquelle des deux proposer.
      .filter((m) => m.length > 1 && !MOTS_VIDES.has(m));
  // Ne plus retirer le contenu entre parenthèses ici : une note Kommo pure
  // ("hésite", "GEM" — déjà traité par ALIAS_ENVIES plus bas) est de toute
  // façon écartée ensuite par le filtre catalogueVocab (mot inconnu du
  // catalogue). Mais une parenthèse peut aussi contenir un vrai nom de
  // lieu précis ("île snorkeling (Ozirea)") — le supprimer aveuglément
  // perdait cette info alors que "Oziréa Island" existe bien au catalogue.
  const motsSignificatifs = (segment: string): string[] => tokenize(segment);

  // Kommo ne sépare pas toujours deux envies distinctes par une virgule
  // (ex. "Speedboat White Island + Hula Hula" — deux activités du catalogue
  // différentes écrites comme un seul segment) — on coupe aussi sur "+",
  // "/" et " et " pour que chaque envie ait une chance d'être isolée.
  const SEPARATEURS_SEGMENTS = /\s*(?:,|\+|\/|&|\bet\b)\s*/gi;

  // Vocabulaire de tous les mots significatifs du catalogue (noms,
  // catégories, tags) — le catalogue ne nomme ses excursions que par ville
  // + moyen de transport ("Le Caire en avion"), jamais par monument. Une
  // envie écrite "Excursion Pyramides du Caire" ne matchera donc jamais mot
  // à mot : "pyramides" n'existe nulle part dans le catalogue. On ignore ces
  // mots hors-catalogue plutôt que de laisser un seul mot inconnu faire
  // échouer tout le groupe alors que "excursion" et "caire" suffisaient.
  // Contrairement à motsSignificatifs (utilisé sur les envies du prospect),
  // on ne retire pas les parenthèses ici : certains noms catalogue précisent
  // l'info distinctive dedans (ex. "Paradise Island (côté Hula Hula)"), et
  // c'est exactement ce texte-là (hay, plus bas) qui sert au matching final.
  const catalogueVocab = new Set<string>();
  catalogue.forEach((item) => {
    tokenize([item.nom, item.categorie, ...(item.tags || [])].join(" ")).forEach((m) =>
      catalogueVocab.add(m)
    );
  });

  // Certains lieux connus des prospects (plage, spot précis...) n'apparaissent
  // jamais tels quels dans le catalogue, qui ne nomme ses activités que par
  // ville/thème générique — "Abu Dabbab" (la plage aux tortues de Marsa Alam)
  // n'existe nulle part dans les noms/tags catalogue, donc le mot ne matche
  // rien. On le réécrit vers le vocabulaire catalogue avant tokenisation.
  // "GEM" (Grand Egyptian Museum) ne doit pas devenir une exigence de mot
  // au même titre que les autres — sinon on écarterait "Le Caire en avion"
  // ou "en voiture privée" quand ce moyen de transport précis est demandé
  // en plus du GEM, alors que ces formules incluent aussi le musée. On
  // retire juste la mention (comme une parenthèse Kommo) et on note à part
  // si le GEM a été demandé, pour orienter par défaut vers la formule qui
  // le nomme explicitement ("Le Caire en mini-bus ViP") — cf. plus bas.
  const demandeGEM = /\bgem\b|grand\s+egyptian\s+museum/i.test(interets);
  const ALIAS_ENVIES: [RegExp, string][] = [
    [/abu\s*dabbab/gi, "tortues Marsa Alam"],
    [/\(?\s*gem\s*\)?/gi, " "],
  ];
  const appliquerAlias = (texte: string) =>
    ALIAS_ENVIES.reduce((acc, [motif, remplacement]) => acc.replace(motif, remplacement), texte);

  const groupesFromText = (texte: string): string[][] =>
    appliquerAlias(texte)
      .split(SEPARATEURS_SEGMENTS)
      .map((seg) => motsSignificatifs(seg).filter((m) => catalogueVocab.has(m)))
      .filter((g) => g.length > 0);

  // "Orange Bay ou Paradise" (un choix entre les deux, pas les deux à la
  // fois) — contrairement à une virgule qui sépare des envies indépendantes
  // et cumulables, "ou" sépare des alternatives d'un même choix. Chaque
  // segment devient un groupe distinct comme avant, mais les alternatives
  // issues d'un même "ou" partagent un altId : dès que l'une est placée,
  // les autres ne sont plus recherchées (cf. groupesOrdonnes plus bas).
  let altSeq = 0;
  const groupesAvecAlternatives = (texte: string): { mots: string[]; altId: number }[] => {
    const groupes: { mots: string[]; altId: number }[] = [];
    appliquerAlias(texte)
      .split(SEPARATEURS_SEGMENTS)
      .forEach((seg) => {
        const altId = altSeq++;
        seg.split(/\s+ou\s+/i).forEach((alt) => {
          const mots = motsSignificatifs(alt).filter((m) => catalogueVocab.has(m));
          if (mots.length > 0) groupes.push({ mots, altId });
        });
      });
    return groupes;
  };

  const groupesInteretDetail = groupesAvecAlternatives(interets);
  const groupesInteret = groupesInteretDetail.map((g) => g.mots);
  const groupesAEviter = groupesFromText(activitesAEviter);

  const jours = datesInRange(dateDebut, dateFin);
  const joursSemaineDispo = new Set(jours.map((d) => WEEKDAY_FR[new Date(d + "T00:00:00").getDay()]));

  // Sous-chaîne plutôt que mot exact : "privé" comme substring matchait
  // aussi "semi-privé" (qui le contient littéralement), un client demandant
  // un speedboat "privé" se voyait donc proposer une formule "semi-privé"
  // (avec d'autres clients à bord) — pas du tout ce qui était demandé. On
  // compare maintenant aux mots du catalogue tokenisés (le tiret garde les
  // mots composés soudés, "semi-privé" reste un seul token différent de
  // "privé"), avec juste une tolérance de préfixe pour le pluriel français
  // ("île" doit quand même matcher le tag "Les îles").
  const matchGroupes = (item: CatalogueItem, groupes: string[][]) => {
    if (groupes.length === 0) return false;
    const hayMots = tokenize([item.nom, item.categorie, ...(item.tags || [])].join(" "));
    return groupes.some((mots) => mots.every((m) => hayMots.some((h) => h === m || h.startsWith(m))));
  };

  // Certains tags désignent un supplément optionnel qui s'ajoute à une
  // simple visite de destination (montgolfière, croisière) plutôt qu'un
  // type d'activité comme les autres — un intérêt générique pour la
  // destination ("Louxor") ne doit jamais suffire à les proposer, sinon on
  // se retrouve à suggérer une montgolfière (ou une croisière à 800€+) que
  // le prospect n'a jamais demandée juste parce qu'elle couvre la même
  // ville. Il faut que le mot lui-même apparaisse dans ses envies.
  const TAGS_PREMIUM_REQUIS = ["Montgolfière", "Croisière"];
  const motsInteretTous = new Set(groupesInteret.flat());

  // Certaines formules existent en version "déconseillée" à côté d'une
  // version recommandée par l'agence (le bus pour Louxor/Le Caire — moins
  // confortable que le mini-bus ; les dauphins "en bassin"/captivité — la
  // plupart des prospects qui disent "nager avec les dauphins" pensent au
  // milieu naturel). On ne les propose jamais par défaut, seulement si le
  // prospect l'a explicitement demandée.
  // Préfixes plutôt que mots exacts : "certifiés"/"certifiée"/"confirmés"
  // s'accordent en genre/nombre selon la phrase, un Set.has() sur le mot
  // exact ratait "certifies" (pluriel) quand seul "certifie" était listé.
  const contientMotCommencantPar = (mots: Set<string>, prefixes: string[]) =>
    prefixes.some((p) => Array.from(mots).some((m) => m.startsWith(p)));
  const VARIANTES_DECONSEILLEES: { estConcerne: (item: CatalogueItem) => boolean; prefixesRequis: string[] }[] = [
    { estConcerne: (item) => /\ben bus\b/i.test(item.nom), prefixesRequis: ["bus"] },
    {
      estConcerne: (item) => /\(en bassin\)|dolphin world/i.test(item.nom),
      // motsInteretTous est désaccentué (cf. tokenize/deaccent) — inutile
      // d'y lister une forme accentuée, elle ne matcherait jamais.
      prefixesRequis: ["bassin", "captivit", "parc", "piscine"],
    },
    // Par défaut on suppose toujours des débutants — la plongée
    // "professionnels" (déjà certifiés, avec niveau) n'est proposée que si
    // le résumé/les envies indiquent explicitement que ce sont des
    // plongeurs confirmés, sinon c'est systématiquement l'initiation.
    {
      estConcerne: (item) => /professionnels/i.test(item.nom),
      prefixesRequis: ["certifi", "profession", "pro", "niveau", "confirm"],
    },
  ];
  const matchInteret = (item: CatalogueItem) => {
    if (!matchGroupes(item, groupesInteret)) return false;
    const tagsPremium = (item.tags || []).filter((t) => TAGS_PREMIUM_REQUIS.includes(t));
    if (!tagsPremium.every((t) => tokenize(t).every((m) => motsInteretTous.has(m)))) return false;
    const variantesConcernees = VARIANTES_DECONSEILLEES.filter((v) => v.estConcerne(item));
    return variantesConcernees.every((v) => contientMotCommencantPar(motsInteretTous, v.prefixesRequis));
  };
  const matchEviter = (item: CatalogueItem) => matchGroupes(item, groupesAEviter);

  // Une envie peut correspondre à une activité tarifée "au groupe" (bateau
  // privatisé : prix au bateau, pas par personne) — exclue plus bas de la
  // suggestion auto faute de pu_adulte exploitable. Sans ce repérage,
  // l'employée ne sait jamais qu'une correspondance existait et pense que
  // le générateur n'a rien trouvé alors qu'il a juste dû l'écarter.
  const activitesTarifGroupeIgnorees = catalogue
    .filter((a) => a.valide)
    .filter((a) => a.categorie !== "Transfert")
    .filter((a) => a.tarif_mode === "groupe")
    .filter((a) => matchInteret(a))
    .map((a) => a.nom);

  const candidats = catalogue
    .filter((a) => a.valide)
    .filter((a) => a.categorie !== "Transfert")
    // Les activités au tarif "groupe" (bateau privatisé, prix au bateau et
    // non par personne) n'ont pas de pu_adulte exploitable — le message
    // généré est toujours au format "X € par personne", donc on les laisse
    // à l'ajout manuel plutôt que d'afficher un prix à 0€.
    .filter((a) => a.tarif_mode === "personne")
    // Un refus explicite du prospect prime sur tout le reste — jamais
    // proposée, quel que soit le score.
    .filter((a) => !matchEviter(a))
    // "(déjà sur place)" ne concerne que les clients déjà logés dans la
    // ville de l'excursion elle-même — sinon il faut la version "depuis
    // Hurghada" (en mini-bus, en voiture privée...). Exception : un circuit
    // Caire/Louxor (cf. popup d'ambiguïté ci-dessous) amène justement le
    // prospect physiquement dans ces deux villes, "déjà sur place" y
    // redevient donc pertinent même si son hôtel est ailleurs.
    .filter((a) => {
      const ville = dejaSurPlaceVille(a.nom) || departDepuisVille(a.nom);
      if (!ville) return true;
      if (preferenceCircuit === "circuit" && (ville === "Le Caire" || ville === "Louxor")) return true;
      return ville.toLowerCase() === villeClient.trim().toLowerCase();
    })
    // Ambiguïté Caire/Louxor tranchée par l'employée (popup) : soit des
    // excursions payantes à la journée depuis Hurghada, soit un circuit —
    // le prospect est alors déjà sur place, les excursions "depuis
    // Hurghada" (en bus/mini-bus/avion/voiture) n'ont plus lieu d'être,
    // seules les variantes "(déjà sur place)" (débloquées ci-dessus) le
    // remplacent. Sans ce tri les deux itinéraires, incompatibles,
    // pouvaient se mélanger.
    .filter((a) => {
      if (preferenceCircuit !== "circuit") return true;
      const estExcursionDepuisHurghada =
        a.categorie === "Excursion" &&
        ((a.tags || []).includes("Le Caire") || (a.tags || []).includes("Louxor")) &&
        !/déjà sur place/i.test(a.nom);
      return !estExcursionDepuisHurghada;
    })
    .map((item) => {
      const joursItem = normalizeJoursDisponibles(item.jours_disponibles);
      const disponibleSurSejour =
        joursItem.length === 0 || jours.length === 0 || joursItem.some((j) => joursSemaineDispo.has(j));
      const enfantsFriendly = (item.tags || []).includes("Enfants");
      const isMultiJour = item.categorie === "Séjour multi-jours";
      // Durée inconnue (nom sans mention de nombre de jours) : trop risqué
      // de deviner combien de jours bloquer sur le séjour, on laisse ces
      // circuits à l'ajout manuel plutôt que de mal les placer.
      const dureeJours = isMultiJour ? parseDureeJours(item.nom) : 1;

      const interetMatch = matchInteret(item);
      // La marge sert de départage, jamais de critère principal — le
      // programme doit d'abord refléter ce que le prospect a dit vouloir
      // faire, pas ce qui rapporte le plus à l'agence.
      let score = (item.marge_pct || 0) * 0.2;
      if (interetMatch) score += 50;
      if (hasJeunesEnfants && enfantsFriendly) score += 20;
      if (hasJeunesEnfants && !enfantsFriendly && item.pu_enfant === 0 && item.pu_adulte > 0) score -= 15;
      if (hasAdos && (item.categorie === "Excursion" || item.categorie === "Séjour multi-jours")) score += 5;
      // GEM demandé sans moyen de transport précisé : on départage vers la
      // formule qui l'inclut explicitement plutôt que le simple mini-bus.
      if (demandeGEM && item.nom.includes("Grand Egyptian Museum")) score += 8;
      // Kommo sépare parfois en plusieurs segments ce qui est en fait une
      // seule envie précise ("safari quad" + "dîner spectacle" plutôt que
      // "safari quad avec dîner spectacle" en un seul bloc). Une activité
      // qui répond à PLUSIEURS groupes d'un coup est presque toujours la
      // bonne réponse la plus précise — sans ce bonus, "Safari Quad Makadi"
      // (générique) pouvait être choisi pour le groupe "safari quad" avant
      // que "dîner spectacle" n'ait sa chance, et la dédup "un seul désert
      // par séjour" empêchait ensuite "Safari quad & dîner spectacle"
      // d'être proposé du tout.
      const nbGroupesSatisfaits = groupesInteret.filter((g) => matchGroupes(item, [g])).length;
      if (nbGroupesSatisfaits > 1) score += (nbGroupesSatisfaits - 1) * 100;

      const prixParPersonne = item.pu_adulte || 0;
      const destinationTags = (item.tags || []).filter((t) => DESTINATION_TAGS.has(t));
      const categorieMD = categorieMerDesert(item);

      return {
        item,
        score,
        disponibleSurSejour,
        joursItem,
        prixParPersonne,
        dureeJours,
        destinationTags,
        categorieMD,
        interetMatch,
        nbGroupesSatisfaits,
      };
    })
    // Ne jamais suggérer une activité que le prospect n'a pas demandée —
    // le générateur propose, il n'invente pas d'envies à sa place. Sans
    // aucune envie exprimée dans la conversation, il ne propose donc rien
    // automatiquement (l'employée ajoute alors à la main).
    .filter((c) => c.disponibleSurSejour && c.dureeJours !== null && c.interetMatch)
    .sort((a, b) => b.score - a.score);

  const usedDates = new Set<string>();
  const usedCatalogueIds = new Set<string>();
  // Comparaison par inclusion (pas d'égalité stricte) car deux tags
  // désignant la même destination ne s'écrivent pas toujours pareil
  // ("Assouan" vs "Assouan & Abu Simbel") — l'un doit quand même bloquer
  // l'autre.
  const usedDestinationTags: string[] = [];
  const destinationDejaCouverte = (tags: string[]) =>
    tags.some((t) =>
      usedDestinationTags.some(
        (u) => t.toLowerCase().includes(u.toLowerCase()) || u.toLowerCase().includes(t.toLowerCase())
      )
    );
  // Les activités "désert" (quad, buggy, safari jeep...) sont des variantes
  // très proches d'une même expérience — en proposer deux dans le même
  // séjour fait doublon plutôt que varier le programme. Une seule suffit,
  // contrairement à "mer" où deux îles différentes restent deux vraies
  // propositions distinctes.
  let desertDejaPropose = false;
  // Deux excursions culturelles (Louxor, Le Caire, Assouan...) à la suite
  // font une journée de trop dans le bus pour la famille — jamais deux
  // jours consécutifs, contrairement aux autres catégories.
  const usedDatesCulture = new Set<string>();
  // Pour varier le séjour (mer/désert, ou plus largement mer/terre), on
  // retient la catégorie posée à chaque date — sert juste à préférer une
  // date qui alterne avec la veille, jamais à bloquer un placement s'il
  // n'y a pas de meilleure option (contrairement à la règle Culture,
  // stricte celle-là).
  const categorieParDate = new Map<string, "mer" | "desert">();
  const lignes: Ligne[] = [];

  const placer = (c: (typeof candidats)[number], date: string) => {
    if (jours.length > 0) {
      const startIdx = jours.indexOf(date);
      for (let k = 0; k < (c.dureeJours || 1); k++) {
        usedDates.add(jours[startIdx + k]);
        if ((c.item.tags || []).includes("Culture")) usedDatesCulture.add(jours[startIdx + k]);
        if (c.categorieMD) categorieParDate.set(jours[startIdx + k], c.categorieMD);
      }
    }
    c.destinationTags.forEach((t) => usedDestinationTags.push(t));
    usedCatalogueIds.add(c.item.id);
    if (c.categorieMD === "desert") desertDejaPropose = true;
    lignes.push({
      id: nextLigneId(),
      catalogueItemId: c.item.id,
      nom: c.item.nom,
      date,
      prixParPersonne: c.prixParPersonne,
      nbPersonnes: nbPersonnes || 2,
      remise: 0,
      remiseLabel: "",
      taxeTransfert: taxeTransfertMontant,
    });
  };

  // Cherche la première date libre pour ce candidat (bloc de dureeJours
  // jours consécutifs, en respectant ses jours de disponibilité) — ou null
  // si aucune date ne convient. Sans dates de séjour connues, seules les
  // activités d'un jour peuvent être placées (pas de date précise).
  const trouverDateLibre = (c: (typeof candidats)[number]): string | null => {
    const dureeJours = c.dureeJours || 1;
    if (jours.length === 0) return dureeJours === 1 ? "" : null;
    const estCulture = (c.item.tags || []).includes("Culture");
    const datesValides = jours
      .map((d, idx) => ({ d, idx }))
      .filter(({ d, idx }) => {
        if (usedDates.has(d)) return false;
        if (c.joursItem.length > 0 && !c.joursItem.includes(WEEKDAY_FR[new Date(d + "T00:00:00").getDay()])) {
          return false;
        }
        if (idx + dureeJours > jours.length) return false;
        for (let k = 0; k < dureeJours; k++) {
          if (usedDates.has(jours[idx + k])) return false;
        }
        if (estCulture) {
          const veille = jours[idx - 1];
          const lendemain = jours[idx + dureeJours];
          if ((veille && usedDatesCulture.has(veille)) || (lendemain && usedDatesCulture.has(lendemain))) {
            return false;
          }
        }
        return true;
      });
    if (datesValides.length === 0) return null;
    // Parmi les dates valides, on préfère celle qui varie par rapport à la
    // veille (mer après désert, désert après mer) — sans jamais bloquer le
    // placement si aucune ne s'y prête, contrairement à la règle Culture.
    if (c.categorieMD) {
      const alternee = datesValides.find(({ idx }) => categorieParDate.get(jours[idx - 1]) !== c.categorieMD);
      if (alternee) return alternee.d;
    }
    return datesValides[0].d;
  };

  // Une activité par envie distincte exprimée — ni plus (pour ne pas noyer
  // le programme sous plusieurs variantes très proches d'une même envie,
  // ex. quatre îles différentes alors qu'une seule "îles" a été demandée),
  // ni moins (tout ce qui a été demandé doit se retrouver dans le
  // programme écrit, cf. Louxor oublié faute de place quand un plafond
  // arbitraire coupait la liste avant d'y arriver). Les groupes qui
  // matchent en priorité une activité multi-jours (croisière, circuit...)
  // sont traités en premier : ils bloquent plusieurs jours d'un coup, mieux
  // vaut leur laisser le choix de la date avant que les activités d'un
  // jour ne fragmentent le calendrier.
  const groupesOrdonnes = groupesInteretDetail
    .map(({ mots, altId }, idx) => ({
      idx,
      altId,
      matches: candidats.filter((c) => matchGroupes(c.item, [mots])).sort((a, b) => b.score - a.score),
    }))
    .sort((a, b) => {
      const aMulti = (a.matches[0]?.dureeJours || 1) > 1 ? 0 : 1;
      const bMulti = (b.matches[0]?.dureeJours || 1) > 1 ? 0 : 1;
      return aMulti !== bMulti ? aMulti - bMulti : a.idx - b.idx;
    });

  // Une fois une alternative d'un "ou" placée, les autres alternatives du
  // même choix ne sont plus recherchées — voir groupesAvecAlternatives.
  const altGroupesPlacees = new Set<number>();

  for (const { matches, altId } of groupesOrdonnes) {
    if (altGroupesPlacees.has(altId)) continue;
    if (matches.length === 0) continue;
    // Si la meilleure réponse à ce groupe répondait déjà à un autre groupe
    // en même temps (score boosté plus haut) et a donc déjà été placée,
    // c'était une seule envie combinée exprimée en deux segments — pas la
    // peine de chercher une deuxième activité de repli pour "compléter"
    // ce groupe, elle n'a pas été demandée séparément.
    if (usedCatalogueIds.has(matches[0].item.id) && matches[0].nbGroupesSatisfaits > 1) continue;
    const disponibles = matches.filter(
      (c) =>
        !usedCatalogueIds.has(c.item.id) &&
        !destinationDejaCouverte(c.destinationTags) &&
        !(desertDejaPropose && c.categorieMD === "desert")
    );
    for (const c of disponibles) {
      const date = trouverDateLibre(c);
      if (date === null) continue;
      placer(c, date);
      altGroupesPlacees.add(altId);
      break;
    }
  }

  return { lignes, activitesTarifGroupeIgnorees };
}
