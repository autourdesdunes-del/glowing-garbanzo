// Coordonnées affichées sur les flyers générés par le CRM (cf.
// CatalogueFlyer.tsx). Même numéro WhatsApp que celui utilisé pour les
// conversations client ailleurs dans l'app (ex. ClientPreviewView.tsx) —
// l'ancien numéro affiché sur les flyers Canva (+201157002473) est
// désormais obsolète (confirmé 2026-08-14).
export const AGENCY_CONTACT = {
  site: "autourdesduneshurghada.com",
  email: "autourdesdunes@gmail.com",
  whatsapp: "+201556221115",
  instagram: "autourdesduneshurghada",
};

// Numéro dédié aux transferts (pick-up), distinct du numéro WhatsApp
// principal de l'agence ci-dessus — c'est lui qui est en contact direct
// avec les chauffeurs, à contacter en priorité pour toute question au
// moment du transfert (demande de Mélanie, 2026-10-05).
export const TRANSFERT_PHONE = "+201119664004";

// URL de l'app CRM déployée — utilisée pour générer les liens publics (sans
// login) des e-mails de carte cadeau ("Envoyer maintenant" / "Changer la
// date"). Pas de variable d'environnement dédiée pour ça (cf. .env.local) :
// en dur ici, comme AGENCY_CONTACT ci-dessus, en attendant un domaine propre.
export const CRM_APP_URL = "https://glowing-garbanzo-one.vercel.app";

// Étapes de la pipeline Prospects, calquées sur le pipeline Kommo (mêmes
// noms d'étape) pour que les deux restent lisibles côte à côte.
export const PROSPECT_STATUTS: string[] = [
  "Prospect",
  "À relancer",
  "Programme envoyé",
  "Demande d'infos envoyée",
];
export const CLIENT_STATUTS: string[] = ["Client confirmé", "Client perdu", "Client annulé"];
export const STATUTS: string[] = [...PROSPECT_STATUTS, ...CLIENT_STATUTS];
// "Client confirmé" ne doit jamais être écrit automatiquement par Kommo/le
// CRM (seule une employée ou la direction crée/transforme une fiche en
// client confirmé, en créant sa propre nouvelle fiche à la main — demande
// de Mélanie, 2026-10-24). Quand Kommo signale un lead "Réservé" sur une
// fiche encore Prospect, elle bascule ici au lieu de "Client confirmé" :
// elle sort des listes actives (ni dans PROSPECT_STATUTS, ni dans
// CLIENT_STATUTS, volontairement) sans jamais se faire passer pour la
// vraie fiche confirmée que l'employée aura créée séparément.
export const CONFIRME_AILLEURS = "Confirmé ailleurs";
// "À préciser" : le canal n'a pas pu être déduit (contact Kommo sans
// téléphone ni pseudo). Volontairement visible sur la carte plutôt que
// masqué derrière un "WhatsApp" par défaut qui était faux une fois sur
// deux (migration 0240).
export const CANAL_A_PRECISER = "À préciser";
export const CANAUX = ["Instagram", "WhatsApp", "TikTok", "Email", "Autre", CANAL_A_PRECISER] as const;
export const RELATIONS = [
  "Bouche à oreille",
  "Instagram",
  "TikTok",
  "Groupe Facebook",
  "Influenceurs",
  "Google",
  "Site internet",
  "Le Petit Futé",
  "Élodie Gossuin",
  "VIP Mélanie",
  "Agence de voyage",
  "TripAdvisor",
  "ChatGPT",
  "GetYourGuide",
  "Autre",
] as const;
// La liste des "infos manquantes" est maintenant partagée en base
// (table infos_manquantes_options) pour que le "+" d'une personne
// enrichisse le menu déroulant de toute l'équipe. Voir ContactStep.

// Lien PayPal.me de l'agence (confirmé par Mélanie le 2026-09-01), utilisé
// sur le bon de confirmation pour un bouton "Payer" pré-rempli avec le
// montant de l'acompte.
export const PAYPAL_ME_LINK = "https://paypal.me/autourdesduneshurgha";

// Adresse PayPal utilisée pour recevoir les acomptes — distincte de
// AGENCY_CONTACT.email (contact général), vue dans les échanges Kommo avec
// les clients (ex. conversation Mathieu Pistre du 2026-09-01).
export const PAYPAL_EMAIL = "autourdesdunespaiements@gmail.com";

// RIB de l'agence pour un règlement par virement bancaire (fourni par
// Mélanie le 2026-09-13, capture du compte NBK) — utilisé sur le bon de
// confirmation. Toujours donner la ligne EUR (pas EGP) : c'est le rappel
// "☺️" que Mélanie ajoute systématiquement au RIB envoyé en manuel.
export const BANK_DETAILS = {
  bankName: "National Bank of Kuwait - Egypt",
  branch: "Hurghada",
  customerName: "AUTOUR DES DUNES HURGHADA",
  ibanEur: "EG290023003303317619972062000",
  swiftCode: "WABAEGCXXXX",
};

export const MODES_PAIEMENT = [
  "PayPal",
  "Espèces EUR",
  "Espèces EGP",
  "Carte bleue",
  "Virement bancaire",
] as const;

// Tags proposés par défaut pour les notes d'équipe (Tableau de bord > File
// d'attente prioritaire) — liste choisie par Mélanie le 2026-10-29. L'équipe
// peut en taper d'autres librement depuis le formulaire ; ceux déjà utilisés
// réapparaissent ensuite dans la liste (voir TeamNotes.tsx), pas besoin de
// les ajouter ici pour qu'ils soient réutilisables.
export const NOTE_EQUIPE_TAGS_DEFAUT = [
  "Info",
  "Problème activité",
  "Problème client",
  "Urgent",
  "Actualité",
  "À transmettre à Bodé",
  "À transmettre à Hossam",
  "En attente",
  "Coordination équipe",
] as const;

// Couleur par tag par défaut — "Urgent"/"Problème client" ressortent en
// rouge pour sauter aux yeux, les deux tags de transmission reprennent les
// couleurs de marque (teal Bodé, or Hossam) pour les distinguer d'un coup
// d'œil. Un tag tapé à la main (non listé ici) retombe sur une couleur de
// NOTE_EQUIPE_TAG_PALETTE, choisie de façon stable selon son texte — voir
// tagColorClass dans TeamNotes.tsx.
export const NOTE_EQUIPE_TAG_COLORS: Record<string, string> = {
  Info: "bg-blue-50 text-blue-700",
  "Problème activité": "bg-orange-100 text-orange-700",
  "Problème client": "bg-red-100 text-red-700",
  Urgent: "bg-red-600 text-white",
  Actualité: "bg-purple-50 text-purple-700",
  "À transmettre à Bodé": "bg-[#0F5C56]/10 text-[#0F5C56]",
  "À transmettre à Hossam": "bg-[#C9973E]/10 text-[#8B4531]",
  "En attente": "bg-yellow-100 text-yellow-800",
  "Coordination équipe": "bg-neutral-100 text-neutral-600",
};

// Palette de repli pour un tag personnalisé (pas dans NOTE_EQUIPE_TAG_COLORS)
// — une couleur stable par texte de tag (voir tagColorClass), pas de gris
// uniforme qui rendrait tous les tags persos indistinguables entre eux.
export const NOTE_EQUIPE_TAG_PALETTE = [
  "bg-teal-50 text-teal-700",
  "bg-pink-50 text-pink-700",
  "bg-indigo-50 text-indigo-700",
  "bg-amber-50 text-amber-700",
  "bg-lime-50 text-lime-700",
  "bg-cyan-50 text-cyan-700",
] as const;

// Notes pré-écrites proposées pour chaque étape de paiement libre — la note
// est obligatoire (voir PaiementsStep) mais doit rester rapide à saisir au
// quotidien, d'où cette liste de raisons les plus fréquentes plutôt qu'un
// champ texte vide à chaque fois. "Autre" laisse toujours la main libre.
export const NOTES_ETAPE_PAIEMENT_PRESETS = [
  "Complément envoyé spontanément par le client",
  "Client avait oublié le cash, payé par un autre mode",
  "Ajout d'une activité sur place réglée à part",
  "Paiement partiel car le client n'avait pas la somme complète",
  "Rattrapage d'un paiement en retard",
  "Réglé différemment de ce qui était prévu initialement",
  "Autre",
] as const;

// Progression du billet d'avion, dans l'ordre réel du processus avec
// Hossam : acompte en attente -> acompte payé, demande à envoyer -> demande
// envoyée, en attente du billet -> billet reçu, à envoyer au client ->
// terminé. Une seule étape à la fois, jamais de cases indépendantes.
export const BILLET_ETAPES = [
  { key: "attente_acompte", label: "① Acompte en attente" },
  { key: "a_envoyer_hossam", label: "② Acompte payé — à envoyer à Hossam" },
  { key: "attente_hossam", label: "③ Envoyé à Hossam — en attente du billet" },
  { key: "a_envoyer_client", label: "④ Billet reçu — à envoyer au client" },
  { key: "termine", label: "⑤ Envoyé au client" },
] as const;

export const VILLES_VOL = [
  "Hurghada",
  "Le Caire",
  "Marsa Alam",
  "Louxor",
  "Assouan",
  "Charm el-Cheikh",
] as const;

export const ASSIGNE_A_OPTIONS = ["Bode", "Sylvie", "Autre"] as const;

// Email du compte Hossam (rôle Direction) — sert à distinguer, dans
// BilletRappels, les rappels billet d'avion qu'il reçoit (en anglais,
// "achetez le billet") de ceux que reçoit le reste de l'équipe (en
// français, "relancez Hossam"). À corriger une fois son compte créé si
// l'adresse réelle diffère.
export const HOSSAM_EMAIL = "neno_hossam@yahoo.com";

// Adresse perso de Mélanie pour l'email de notification "nouvelle demande
// de congé" (demande du 2026-09-29) — distincte de son compte CRM.
export const MELANIE_ALERT_EMAIL = "meeelanie.martin@sfr.fr";

export const MOMENTS = ["Matin", "Après-midi", "Journée", "Plusieurs jours"] as const;
export const OPTIONS_PRESETS = ["Guide francophone", "Privatif", "Parachute", "2ème île", "Autre"] as const;
export const RAISONS_REMBOURSEMENT = [
  "Annulation",
  "Problème activité",
  "Dédommagement",
  "Autre",
] as const;

export const TYPE_MODIFICATION_OPTIONS = ["Tarif", "Horaire", "Programme", "Autre"] as const;

export const JOURS_SEMAINE = [
  "Lundi",
  "Mardi",
  "Mercredi",
  "Jeudi",
  "Vendredi",
  "Samedi",
  "Dimanche",
] as const;

export const GUIDE_OPTIONS = [
  "Aucun",
  "Guide francophone",
  "Guide anglophone",
  "Guide germanophone",
  "Guide russophone",
  "Autre",
] as const;

export const INCLUS_PRESETS = [
  "Transfert hôtel",
  "Repas du midi",
  "Boissons",
  "Eau",
  "Matériel snorkeling",
  "Équipement de plongée",
  "Entrées / droits d'accès",
  "Assurance",
  "Pourboires guide",
] as const;

export const DUREE_OPTIONS = ["1h", "2h/2h30", "Demi-journée", "Journée", "Plusieurs jours"] as const;

// Pour un transfert, "Demi-journée"/"Journée" n'ont pas de sens et la durée
// n'est pas toujours pertinente à préciser — on autorise donc de ne rien
// mettre, en plus d'un sous-ensemble des durées courtes.
export const DUREE_OPTIONS_TRANSFERT = ["", "1h", "2h/2h30", "Plusieurs jours"] as const;

// Zones d'hôtel desservies par les transferts aéroport — le tarif d'un
// transfert dépend de la zone (plus ou moins loin de l'aéroport) ET du
// véhicule utilisé (voiture ou van selon le nombre de personnes), jamais
// d'un prix par personne unique.
export const ZONES_TRANSFERT = [
  "Hurghada",
  "Sahl Hasheesh",
  "Makadi",
  "El Gouna",
  "Safaga",
  "Louxor",
  "Assouan",
  "Le Caire",
  "Marsa Alam",
  "Autre",
] as const;

export const VEHICULES_TRANSFERT = ["Voiture (jusqu'à 3 pers.)", "Van (4 pers. et +)"] as const;

export const NON_INCLUS_PRESETS = [
  "Boissons alcoolisées",
  "Pourboires",
  "Dépenses personnelles",
  "Assurance annulation",
  "Transfert hôtel",
  "Location de matériel",
  "Photos / vidéos",
  "Déjeuner",
] as const;

export const A_PREVOIR_PRESETS = [
  "Maillot de bain",
  "Serviette",
  "Crème solaire",
  "Chaussures fermées",
  "Copie du passeport",
  "Espèces sur place",
  "Vêtements légers",
  "Casquette / chapeau",
] as const;

export const CATALOGUE_TAGS_PRESETS = [
  "Activités en mer",
  "Activités désert",
  "Culture",
  "Aventure",
  "Détente",
] as const;

// Champs additionnels que le Catalogue peut rendre obligatoires sur une
// réservation, selon le type d'activité (brief section réservations).
// Liste fermée : chaque valeur a un champ de saisie dédié dans
// ReservationCard, contrairement aux presets "inclus/non-inclus" qui
// acceptent du texte libre.
// Constante à part (plutôt qu'un literal dupliqué à chaque endroit qui le
// compare) — un renommage ici (ex. ajout de "/ souk" le 2026-09-18) oubliait
// sinon les copies figées ailleurs (AddActivityWizard.tsx, resa.ts), qui ne
// reconnaissaient alors plus ce champ comme "déjà géré" : il retombait à
// tort dans la liste générique des champs personnalisés, faisant apparaître
// une case à cocher en double à côté du menu déroulant dédié (vécu sur "Le
// Caire 1 jour"/"Le Caire 2 jours", remonté par Mélanie le 2026-09-19).
export const CHAMP_SITE_VISITE_CAIRE =
  "Site visité au Caire (musée / Saqqarah / citadelle / Grand Egyptian Museum / souk)";

export const CHAMPS_REQUIS_PRESETS = [
  "Pointure",
  "Créneau (matin / après-midi / coucher de soleil)",
  "Conducteurs & passagers",
  "Vol & horaire",
  CHAMP_SITE_VISITE_CAIRE,
] as const;

export const CRENEAUX_ACTIVITE = ["Matin", "Après-midi", "Coucher de soleil"] as const;

// Choix impératif du site visité pour les activités Le Caire (musée,
// Saqqarah, citadelle, ou le nouveau Grand Egyptian Museum, qui applique un
// supplément — voir GRAND_EGYPTIAN_MUSEUM_SUPPLEMENT dans resa.ts).
export const SITES_CAIRE = [
  "Musée du Caire (ancien musée)",
  "Saqqarah",
  "Citadelle Mohamed Ali",
  "Grand Egyptian Museum (nouveau musée)",
  "Souk",
] as const;

export const CATALOGUE_CATEGORIES = [
  "Excursion",
  "Transfert",
  "Séjour multi-jours",
  "Autre",
] as const;

export const STATUT_COLORS: Record<string, string> = {
  Prospect: "#8FB8F6",
  "À relancer": "#E8D96B",
  "Programme envoyé": "#F0C368",
  "Demande d'infos envoyée": "#F3B8BE",
  "Client confirmé": "#059669",
  "Client perdu": "#9CA3AF",
  "Client annulé": "#C4453A",
  [CONFIRME_AILLEURS]: "#9CA3AF",
};

// Options de règle d'annulation par activité (Catalogue) — voir
// resa.ts:reglementAnnulation pour le calcul remboursable/non remboursable
// qui en découle.
export const REGLES_ANNULATION = [
  { key: "hurghada_24h", label: "Hurghada — remboursable jusqu'à 24h avant" },
  { key: "culturelle_48h", label: "Excursion culturelle (hors Hurghada) — 48h avant" },
  { key: "siwa_desert_10j", label: "Siwa / Désert Blanc — 10 jours avant" },
  { key: "non_remboursable", label: "Non remboursable (billet d'avion, croisière, hôtel...)" },
] as const;

export const RAISONS_ANNULATION = [
  "Météo",
  "Client ne veut plus",
  "Malade",
  "Changement de programme",
  "Non-présentation",
  "Autre",
] as const;

// Qui est à l'origine de l'annulation — une annulation agence ou
// gouvernement (ex. Montgolfière annulée pour météo par les autorités) est
// toujours remboursable, sans exception Hossam à valider, contrairement à
// une annulation client où la règle par activité s'applique.
export const ANNULATION_TYPES = [
  { value: "client", label: "Annulation client" },
  { value: "agence", label: "Annulation agence" },
  { value: "gouvernement", label: "Annulation gouvernement" },
] as const;

// Zones où un hôtel de la mer Rouge peut se trouver — proposées dans la
// pop-up "Hôtel non répertorié" (ContactStep) et alignées sur les villes
// déjà utilisées dans transfert_taxes, pour que la taxe de transfert se
// déduise automatiquement dès que l'hôtel est classé. "Hurghada" n'a
// jamais de taxe (voir hotelMatch.sur_hurghada).
export const ZONES_HOTEL = [
  "Hurghada",
  "El Gouna",
  "Sahl Hasheesh",
  "Makadi",
  "Soma Bay",
  "Safaga",
  "El Qoseir",
  "Marsa Alam",
] as const;
