export type ActivityLogEntry = {
  id: string;
  client_id: string | null;
  table_name: string;
  record_id: string;
  action: "insert" | "update" | "delete";
  actor_email: string | null;
  created_at: string;
  // Phrase lisible ("a ajouté l'activité « Louxor en mini-bus »") construite
  // par le trigger SQL à partir de l'ancienne/nouvelle ligne — vide pour les
  // cas non couverts, l'affichage retombe alors sur le libellé générique
  // action + table (voir actionLabel/tableLabel dans client-steps.tsx).
  description: string | null;
  // Diff complet {champ: {old, new}} de TOUS les champs "utiles" modifiés
  // (hors colonnes de synchro/bookkeeping, voir migration 0143) — null pour
  // les entrées créées avant cette migration, ou un insert/delete simple.
  changes: Record<string, { old: unknown; new: unknown }> | null;
};

export type CatalogueItem = {
  id: string;
  nom: string;
  categorie: string;
  tags: string[];
  description: string;
  disponibilites: string;
  jours_disponibles: string[];
  // Délai minimum de réservation en ligne (demande de Mélanie, 2026-12-18) :
  // le site ne propose jamais une date plus tôt que
  // aujourd'hui + delai_reservation_jours, et bascule au jour suivant une
  // fois l'heure limite (heure d'Égypte) dépassée — voir premiereDatePossible()
  // côté site (src/lib/types.ts de autour-des-dunes-vitrine).
  delai_reservation_jours: number;
  delai_reservation_heure_limite: number;
  // Disponibilité sur demande (demande de Mélanie, 2026-12-17) : le client
  // choisit n'importe quelle date (dans la limite du délai ci-dessus), et
  // la demande part marquée « à vérifier avant de confirmer » plutôt que
  // de laisser croire que le départ est garanti — voir
  // libelleStatutDemande() et surDemande sur DemandeReservationLigne.
  disponibilite_sur_demande: boolean;
  pu_adulte: number;
  pu_enfant: number;
  pu_bebe: number;
  pu_accompagnateur: number;
  pu_enfant_3ans: number;
  // Tranche d'âge libre pour pu_enfant_3ans (demande de Mélanie,
  // 2026-12-18) — vide = repli sur le libellé par défaut ("2-3 ans",
  // ou "4-7 ans" pour les montgolfières), voir CataloguePrimitives.tsx.
  pu_enfant_3ans_age: string;
  pu_adulte_age: string;
  pu_enfant_age: string;
  pu_bebe_age: string;
  pu_accompagnateur_age: string;
  tarif_mode: "personne" | "groupe";
  prix_groupe_base: number;
  prix_groupe_base_pax: number;
  prix_groupe_extra1: number;
  prix_groupe_extra1_age: string;
  prix_groupe_extra_enfant: number;
  prix_groupe_extra_enfant_age: string;
  prix_groupe_note: string;
  // Capacité physique (ex. Buggy = 2 places, bébés non comptés) et
  // suggestions affichées côté vitrine publique quand le groupe du client
  // la dépasse — voir migration 0165.
  capacite_max_personnes: number | null;
  activite_alternative_id: string | null;
  activite_complement_id: string | null;
  // Vente additionnelle (BRIEF_VENTE_ADDITIONNELLE.md, 2026-11-06) — sans
  // rapport avec activite_complement_id ci-dessus (lui reste réservé au
  // dépassement de capacité). "Pour compléter votre voyage" côté
  // vitrine : une logique d'itinéraire que Mélanie choisit à la main,
  // l'historique ne la devine pas (ex. Le Caire 1 jour → transfert
  // Hurghada, croisière, Louxor). Ordre du tableau = ordre d'affichage.
  complements: string[];
  // "À découvrir" côté vitrine (calculé automatiquement, voir
  // activites_co_reservees côté base) ne doit jamais proposer cette
  // activité — versions bus, circuits, croisières (cannibalisent ou
  // diluent la marge) et transferts (n'ont de sens que dans le bloc
  // ci-dessus). Reste réservable et visible au catalogue normalement.
  exclu_suggestions: boolean;
  // Choisi manuellement par l'équipe pour la section "Nos incontournables"
  // de la page d'accueil de la vitrine — jamais déduit automatiquement.
  mis_en_avant: boolean;
  // Nom public de la vitrine, distinct du nom interne catalogue (qui peut
  // contenir des parenthèses longues ou une casse incohérente) — vide =
  // on affiche le nom interne tel quel côté public (migration 0174).
  nom_affichage: string;
  // Zone où se déroule l'activité — exonère de taxe de transfert un client
  // logé dans la même zone (migration 0180). Vide = pas d'exonération, à
  // valider activité par activité (seule Mini Egypt confirmée pour
  // l'instant).
  zone_activite: string;
  // Vraies citations d'avis Google/TripAdvisor collées à la main par
  // l'équipe pour l'onglet "Avis" de la fiche vitrine (migration 0173) —
  // jamais générées automatiquement, jamais importées.
  avis_verbatims: { prenom: string; texte: string; source: string }[];
  // Suppléments par zone d'hôtel (ex. {"Sahl Hasheesh": 10}) — vide tant
  // que le vrai barème n'a pas été communiqué (migration 0177).
  supplements_zones: Record<string, number>;
  // Photos supplémentaires pour le carrousel vitrine, photo_path reste la
  // couverture (migration 0177).
  galerie: string[];
  // Décharge de responsabilité à signer sur place (migration 0177).
  decharge_requise: boolean;
  // Options payantes génériques (ex. "Spa privé") — migration 0178.
  options_supplementaires: {
    nom: string;
    description: string;
    prix: number;
    unite: "par_personne" | "par_groupe";
  }[];
  // Sous-ensemble de "Matin"/"Début d'après-midi"/"Fin d'après-midi"
  // proposé au client pour cette activité — migration 0178.
  creneaux_disponibles: string[];
  haute_saison_debut: string;
  haute_saison_fin: string;
  haute_saison_pu_adulte: number;
  haute_saison_pu_enfant: number;
  necessite_verif_hebergement_assouan: boolean;
  // Activités où l'agence organise elle-même le transfert (chameau, cheval,
  // city tour, Aqua Park, spa, Mini Egypt, parachute ascensionnel) : un
  // client seul mobilise tout de même un véhicule entier, d'où ce
  // supplément — voir migration 0129 et la Formation ADD "Nos produits".
  supplement_solo_actif: boolean;
  supplement_solo_prix: number;
  // Déplacée dans catalogue_activites_marge (migration 0230) : la colonne
  // n'existe plus sur catalogue_activites en base, donc jamais présente
  // dans un SELECT * fait par un compte équipe. Optionnelle ici car elle
  // n'est fournie (mergée côté AppShell) que pour la Direction — ailleurs
  // (générateur de programme, etc.) elle est simplement absente.
  marge_pct?: number;
  specificites: string;
  // Note client affichée sur la vitrine publique (ex. "Minimum 2 personnes
  // requises") — à ne jamais confondre avec `specificites` ci-dessus, qui
  // mélange des consignes internes et ne doit jamais partir au client.
  info_importante: string;
  horaire_approx: string;
  duree: string;
  prochaine_disponibilite: string;
  prochaines_dispo_dates: string[];
  guide: string;
  guide_francophone_sur_demande: boolean;
  guide_egyptologue: boolean;
  guide_supplement: boolean;
  guide_supplement_prix: number;
  regle_annulation: "hurghada_24h" | "culturelle_48h" | "siwa_desert_10j" | "non_remboursable";
  programme: string;
  inclus: string;
  inclus_liste: string[];
  non_inclus: string;
  non_inclus_liste: string[];
  a_prevoir: string;
  a_prevoir_liste: string[];
  // Paragraphe d'instructions qui remplace entièrement la ligne "à prévoir"
  // du message pick-up client quand rempli (ex. Louxor : breakfast box,
  // late dinner) — certaines activités ne se résument pas à une liste
  // d'objets à emporter.
  message_special: string;
  point_rdv: string;
  photo_path: string;
  // Visuel (PDF ou photo) envoyé en complément du message pick-up au
  // client — un seul par activité, téléchargeable depuis Suivis > Pick-up
  // pour que l'équipe n'ait pas à aller le chercher ailleurs à chaque fois.
  flyer_pickup_path: string;
  valide: boolean;
  champs_requis_liste: string[];
  ordre: number;
  created_at: string;
  updated_at: string;
};

// Un emplacement du pack — une ou plusieurs activités catalogue
// alternatives ("OU"), ex. {ordre: 1, catalogue_item_ids: ["<Le Caire>", "<Louxor>"]}.
export type PackSlot = {
  ordre: number;
  catalogue_item_ids: string[];
};

// Regroupement de plusieurs activités catalogue vendues ensemble à un prix
// par personne inférieur à la somme des activités prises séparément (ex.
// PACK EXPLORATION : Caire ou Louxor + Maison des dauphins + Safari, à
// 125€/pers). Chaque emplacement peut proposer un choix parmi plusieurs
// activités ("OU") — voir PackSlot. Le prix se répartit ensuite au prorata
// sur chaque activité créée (voir packSlotPrix dans resa.ts).
export type Pack = {
  id: string;
  nom: string;
  description: string;
  inclus: string;
  photo_path: string;
  prix_adulte: number;
  prix_enfant: number;
  valide: boolean;
  ordre: number;
  slots: PackSlot[];
  created_at: string;
  updated_at: string;
};

export type CatalogueFaq = {
  id: string;
  catalogue_item_id: string;
  question: string;
  reponse: string;
  created_at: string;
};

// Un jour du programme d'un circuit/activité sur plusieurs jours (ex. Le
// Caire 2 jours, Abu Simbel...) — en plus du champ libre "programme",
// toujours disponible pour les activités simples d'une seule journée.
export type CatalogueJour = {
  id: string;
  catalogue_item_id: string;
  titre: string;
  description: string;
  ordre: number;
  created_at: string;
};

export type ReservationOption = {
  id: string;
  reservation_id: string;
  nom: string;
  prix: number;
  quantite: number;
  // Vrai pour une option de croisière (Montgolfière, Abu Simbel, transfert)
  // dont le prix est en réalité compté sur sa propre carte, créée à sa date
  // réelle — jamais compté deux fois dans le total de la croisière.
  prix_compte_ailleurs: boolean;
  // Vrai pour une option ajoutée automatiquement suite à un choix ferme
  // (ex. "passer en privatif" après un jour indisponible) — non modifiable
  // ni supprimable ensuite, contrairement à une option ajoutée normalement.
  verrouille: boolean;
};

export type CatalogueTarif = {
  id: string;
  catalogue_item_id: string;
  label: string;
  pu: number;
  created_at: string;
};

export type CatalogueOption = {
  id: string;
  catalogue_item_id: string;
  nom: string;
  prix: number;
  mode: "personne" | "groupe";
  // Texte explicatif (conditions, éligibilité...) affiché en petit sous le
  // nom de l'option — le nom lui-même reste court (ex. "Montgolfière").
  description: string;
  created_at: string;
};

// Tarif forfaitaire d'un transfert selon la zone de l'hôtel (Hurghada, Sahl
// Hasheesh, Makadi, El Gouna, Safaga…) et le véhicule utilisé (voiture,
// van…) — le prix n'est jamais par personne, c'est un forfait pour le
// trajet entier, propre à chaque activité de type "Transfert".
export type CatalogueTransfertTarif = {
  id: string;
  catalogue_item_id: string;
  zone: string;
  vehicule: string;
  prix: number;
  ordre: number;
  created_at: string;
};

export type ReservationTarif = {
  id: string;
  reservation_id: string;
  label: string;
  pu: number;
  quantite: number;
  created_at: string;
};

export type Reservation = {
  id: string;
  client_id: string;
  nom_activite: string;
  catalogue_item_id: string | null;
  // Carte créée automatiquement pour une option de croisière (Montgolfière,
  // Abu Simbel, transfert) qui a lieu à une date différente de la croisière
  // elle-même — pointe vers la réservation "Croisière" d'origine.
  parent_reservation_id: string | null;
  // Renseignés quand cette activité a été ajoutée via un Pack — son prix
  // (pu_adulte/pu_enfant) est alors sa propre part du prix pack, calculée
  // au prorata, jamais 0€, pour qu'une annulation individuelle se comporte
  // comme une réservation normale sans casser les autres cartes du pack.
  pack_id: string | null;
  pack_nom: string;
  date_debut: string | null;
  date_fin: string | null;
  moment: string;
  horaire_souhaite: string;
  ile_selectionnee: string;
  ile_selectionnee_2: string;
  pu_adulte: number;
  pu_enfant: number;
  pu_bebe: number;
  pu_accompagnateur: number;
  pu_enfant_3ans: number;
  // Tranche d'âge affichée pour pu_enfant_3ans, snapshotée depuis le
  // catalogue au moment de l'ajout (même logique que les autres
  // pu_* ci-dessus) — "" = repli sur le libellé par défaut (voir
  // resaBreakdown()/generateClientDocument.ts).
  pu_enfant_3ans_age: string;
  tarif_mode: "personne" | "groupe";
  prix_groupe_base: number;
  prix_groupe_extra1: number;
  prix_groupe_extra_enfant: number;
  participants_mode: "tous" | "custom";
  participants_adultes: number;
  participants_enfants: number;
  participants_bebes: number;
  participants_accompagnateurs: number;
  participants_enfants_3ans: number;
  participants_extra1: number;
  participants_extra_enfants: number;
  participants_extra_bebes: number;
  participants_noms: string;
  pax_override: string;
  egypt_block_note: string;
  transfert_inclus: boolean;
  transfert_montant: number;
  reduction_montant: number;
  reduction_motif: string;
  activite_offerte: boolean;
  zone_transfert: string;
  vehicule_transfert: string;
  horaire_approx: string;
  pickup_reel: string;
  // Vrai quand pickup_reel a lieu la veille au soir de date_debut (ex. Le
  // Caire en mini-bus, pick-up 23:35 la veille pour un départ très matinal)
  // — l'activité reste affichée le jour J, seul le tri en tient compte.
  pickup_veille: boolean;
  // Vrai quand cette activité n'a jamais de pick-up à envoyer côté agence
  // (guide qui contacte le client directement, chauffeur déjà prévu pour un
  // transfert aéroport...) — retire la réservation de "Pick-ups manquants"
  // sans jamais demander de remplir pickup_reel.
  pickup_non_requis: boolean;
  // Trace d'une correction de pick-up après une première confirmation —
  // jamais renseignés à la toute première saisie, seulement quand l'heure
  // change ensuite (ex. chauffeur en avance/retard le matin même).
  pickup_reel_precedent: string;
  pickup_modifie_le: string | null;
  pickup_modifie_par_nom: string;
  point_rdv: string;
  inclus: string;
  non_inclus: string;
  a_prevoir: string;
  info_importante: string;
  // Programme détaillé jour par jour, propre à ce client (ex. circuit
  // Louxor 2 jours avec horaires) — texte libre multi-lignes, distinct du
  // champ "programme" du catalogue (générique, commun à tous les clients).
  programme_personnalise: string;
  photo_path: string;
  pointure: string;
  creneau: string;
  site_caire: string;
  nb_conducteurs: number | null;
  nb_passagers: number | null;
  nb_quad: number | null;
  nb_buggy_normal: number | null;
  nb_buggy_famille: number | null;
  numero_vol: string;
  horaire_vol: string;
  photo_vol_path: string | null;
  champs_requis_coches: string[];
  statut_resa: "Brouillon" | "Confirmée" | "Annulée";
  annulation_raison: string;
  annulation_date: string | null;
  // Heure de l'annulation ("09:00") — optionnelle, affichée à côté de
  // annulation_date sur le titre barré rouge quand elle est connue.
  annulation_heure: string;
  annulation_remb_avoir: "" | "rembourse" | "avoir";
  annulation_exception_hossam: boolean;
  annulation_prevenir_hossam: boolean;
  // Qui est à l'origine de l'annulation — distinct de annulation_raison
  // (Météo, Client ne veut plus...) : une annulation agence/gouvernement
  // est toujours remboursable sans exception Hossam à valider.
  annulation_type: "client" | "agence" | "gouvernement";
  // Résultat du calcul de délai (24h/48h/10j selon l'activité, voir
  // reglementAnnulation) au moment exact de l'annulation — figé pour ne
  // jamais être recalculé plus tard avec une date qui a changé.
  annulation_delai_raison: string;
  // Le client avait-il déjà payé quelque chose (acompte encaissé ou solde
  // payé) au moment précis de l'annulation — figé à cet instant via
  // clientAPayeQuelqueChose(client), jamais recalculé plus tard avec l'état
  // courant du client. Distinct de annulation_remb_avoir : une activité
  // payée peut être annulée sans remboursement accordé (non remboursable,
  // ou exception refusée) — les deux ensemble donnent "payé, non remboursé".
  annulation_paye_avant: boolean;
  // Annulation partielle : uniquement le vol en montgolfière d'une
  // excursion combinée (ex. "Louxor 1 jour visites & 1 jour Montgolfière")
  // annulé par le gouvernement — l'activité reste "Confirmée" (visites,
  // transferts... inchangés), voir AnnulerMontgolfiereModal. Distinct de
  // statut_resa "Annulée", qui annule toute l'activité.
  montgolfiere_annulee: boolean;
  montgolfiere_annulee_date: string | null;
  // Annulation partielle des PARTICIPANTS d'une activité (ex. famille de 4
  // au quad, 2 annulent, 2 y vont quand même) — voir
  // RetirerParticipantsModal. participants_adultes/enfants ci-dessus
  // reflètent déjà le nombre restant (participants_mode passe à "custom") ;
  // ces deux champs ne servent qu'à garder une trace de ce qui a été retiré
  // pour l'affichage (badge, motif), jamais utilisés dans les calculs.
  participants_retires: number;
  participants_retires_motif: string;
  billet_requis: boolean;
  billet_etape: string;
  billet_demande_envoyee_le: string | null;
  billet_date: string | null;
  billet_lien: string;
  // Plusieurs billets/photos peuvent être nécessaires pour une même
  // activité (plusieurs passagers, plusieurs segments) — billet_lien reste
  // pour la compatibilité des anciennes données mais l'UI lit/écrit
  // désormais sur ce tableau.
  billet_liens: string[];
  billet_notes: string;
  billet_verifie: boolean;
  billet_recu_le: string | null;
  billet_ville_depart: string;
  billet_ville_arrivee: string;
  billet_nom_complet: string;
  avoir_utilise: number;
  enfants_monte: string[];
  // Qui a créé cette activité — pour le rapport "réservations par employée"
  // du Manager. Rempli seulement à partir de la mise en place (pas de
  // reprise rétroactive) : peut rester vide sur les activités plus
  // anciennes.
  cree_par_id: string | null;
  cree_par_nom: string;
  // Statut de paiement de CETTE activité précise, indépendant du solde
  // partagé du client (client.solde_*) — chaque activité a son propre badge,
  // modifiable sans jamais toucher au solde ni à une reprise en attente sur
  // une autre activité (l'ancien système faisait ça, incident Carine
  // LELOIR : changer une activité effaçait en silence un règlement dû
  // ailleurs — demande de Mélanie le 16/09 de revenir à un badge par
  // activité, mais réellement indépendant cette fois). Une des clés de
  // STATUT_PAIEMENT_OPTIONS (resa.ts) — "attente" par défaut en base pour
  // toute nouvelle activité, jamais hérité d'un solde déjà marqué payé.
  paiement_statut: string;
  created_at: string;
  updated_at: string;
};

// Une ligne du panier d'une demande (voir DemandeReservation) — exactement
// la forme envoyée par le panier de la vitrine publique (projet
// "autour-des-dunes-vitrine", src/lib/cart-context.tsx), jamais retouchée.
export type DemandeReservationLigne = {
  lineId: string;
  catalogue_item_id: string;
  nom: string;
  date: string;
  adultes: number;
  enfants: number;
  bebes: number;
  prixTotal: number;
  // Réponses aux champs additionnels demandés par cette activité (ex.
  // "Créneau souhaité" pour le Spa) — absent sur les demandes envoyées
  // avant ce champ, d'où le optionnel.
  champsRequis?: Record<string, string>;
  // Supplément voyageur seul, déjà inclus dans prixTotal mais isolé ici
  // pour que l'équipe le voie sans recalculer — absent sur les demandes
  // envoyées avant ce champ.
  supplementSolo?: number;
  // Hôtel tel que tapé/choisi par le client côté vitrine (absent sur les
  // demandes envoyées avant ce champ) — toujours présent même si la zone
  // n'a pas pu être déduite automatiquement (voir zoneHotel).
  hotelTexte?: string;
  // Zone d'hôtel déduite côté vitrine et taxe de transfert déjà incluse
  // dans prixTotal, isolée ici pour que l'équipe la voie sans recalculer.
  // zoneHotel vide + taxeTransfert vide/0 = détection automatique
  // impossible, montant à confirmer à la main par l'équipe.
  zoneHotel?: string;
  taxeTransfert?: number;
  // Texte libre saisi par le client à l'étape 3 du tunnel (récupération
  // ailleurs, pas de retour à l'hôtel, etc.) — information opérationnelle
  // critique, à transmettre telle quelle sans reformulation. Absent sur
  // les demandes envoyées avant ce champ.
  demandesSpeciales?: string;
  // Consentement facultatif à l'usage promotionnel de photos — distinct de
  // la décharge obligatoire ci-dessous.
  consentementPhotos?: boolean;
  // Horodatage ISO de l'acceptation de la décharge obligatoire, "" si
  // l'activité n'en demandait pas, absent sur les demandes envoyées avant
  // ce champ.
  dechargeAccepteeLe?: string;
  // Copié depuis disponibilite_sur_demande au moment de l'ajout au panier
  // (demande de Mélanie, 2026-12-17) — l'équipe doit vérifier la
  // disponibilité réelle à cette date avant de répondre au client. Absent
  // sur les demandes envoyées avant ce champ (= false).
  surDemande?: boolean;
};

// Demande de réservation reçue depuis la vitrine publique — simple "boîte
// de réception" que l'équipe consulte et transforme en vrai dossier client
// à la main (comme pour une demande WhatsApp) ; rien ici ne crée jamais
// automatiquement de client ni de réservation. Voir migration
// 0163_demandes_reservation.sql.
export type DemandeReservation = {
  id: string;
  nom: string;
  email: string;
  telephone: string;
  panier: DemandeReservationLigne[];
  message: string;
  statut: "nouvelle" | "traitee" | "ignoree";
  created_at: string;
};

export type Remboursement = {
  id: string;
  client_id: string;
  montant: number;
  raison: string;
  raison_autre: string;
  details: string;
  activite_id: string | null;
  date_probleme: string | null;
  mode: string;
  par: string;
  date_remboursement: string | null;
  // Horodatage exact (date + heure) du moment où le remboursement a été
  // marqué "Effectué" — date_remboursement reste une simple date pour
  // l'affichage/tri existant.
  date_remboursement_ts: string | null;
  statut: "En attente" | "Effectué";
  paypal_email: string;
  rib_photo_path: string | null;
  // Preuve photo (capture PayPal, virement...) — obligatoire pour marquer
  // "Effectué", consultable ensuite depuis la fiche client.
  preuve_photo_path: string | null;
  created_at: string;
  // Uniquement significatif quand raison === "Dédommagement" — qui paie
  // réellement le geste (impact CA/marge dans DirectionView.tsx). Éditable
  // seulement côté Direction, l'employée qui saisit le remboursement ne le
  // sait presque jamais au moment de la saisie.
  prise_en_charge: "agence" | "prestataire";
};

// Tâche libre ajoutée à la main par la Direction dans la "Liste prioritaire"
// du tableau de bord (ex. "finir le CRM") — cocher la retire de la liste.
export type DirectionTache = {
  id: string;
  texte: string;
  fait: boolean;
  created_at: string;
};

// Crédit "à utiliser pendant le séjour" du client — se consomme au fil des
// activités ajoutées (montant_restant) au lieu d'être versé une fois comme
// un remboursement. Pas de date de fin propre : elle suit toujours
// client.date_fin.
export type Avoir = {
  id: string;
  client_id: string;
  montant: number;
  montant_restant: number;
  raison: string;
  raison_autre: string;
  activite_id: string | null;
  date_probleme: string | null;
  // Note libre, facultative : où cet avoir (ou une partie) a été utilisé —
  // ex. "25 € sur le transfert hôtel Sheraton". Purement manuel, à
  // renseigner par l'employé quand il le sait ; rien ne le déduit
  // automatiquement (l'avoir peut aussi être consommé via le bouton
  // "Utiliser l'avoir" sur une nouvelle activité, sans lien formel entre
  // les deux enregistrements).
  utilise_sur: string;
  created_at: string;
};

// Étape de paiement libre entre l'acompte et le solde (voir migration 0094)
// — l'acompte et le solde restent uniques, ces étapes sont des règlements
// intermédiaires additionnels (ex. un 2e PayPal, puis des espèces, puis
// une CB).
export type PaiementEtape = {
  id: string;
  client_id: string;
  montant: number;
  mode: string;
  date: string | null;
  note: string;
  // Activité où l'argent a été remis en main propre (espèces/CB) — vide
  // pour PayPal/virement, qui ne passent jamais par une activité précise.
  activite_nom: string;
  // Montant réellement remis en livres égyptiennes quand mode = "Espèces
  // EGP" (montant ci-dessus reste toujours l'équivalent €) — 0 sinon, utile
  // pour vérifier la caisse Égypte sans recalculer à partir d'un taux.
  montant_egp: number;
  // Paiement PayPal à l'origine de cette ligne, pour les frais offerts
  // (migration 0237) — permet d'annuler le geste sans deviner quelle
  // ligne correspond. null pour toutes les autres étapes.
  paypal_paiement_id?: string | null;
  created_at: string;
};

// Paiement à venir, en nombre libre — contrairement à client.reprise_montant
// (une seule case), plusieurs lignes "en_attente" peuvent coexister pour un
// même client (ex. 825€ le 17/10, 1355€ le 20/10 — deux tranches distinctes
// du même reste à payer). "regle" une fois encaissé, voir confirmerPaiementPrevu
// (ClientDetail.tsx), qui crée alors la ligne paiements_etapes correspondante.
export type PaiementPrevu = {
  id: string;
  client_id: string;
  montant: number;
  mode: string;
  date_prevue: string | null;
  activite_id: string | null;
  activite_nom: string;
  statut: "en_attente" | "regle";
  regle_le: string | null;
  note: string;
  created_par_nom: string;
  created_at: string;
};

export type Verification = {
  id: string;
  client_id: string;
  nom: string;
  date: string | null;
  // Rempli automatiquement avec le vrai compte connecté au moment de
  // l'ajout — "nom" reste la signature tapée à la main, ceci sert au
  // calcul fiable du rappel personnel (PersonalNudgeAlert).
  verifie_par_id: string | null;
  created_at: string;
};

// Une case cochée dans la checklist générale du panneau "Vérification de
// dossier" (voir src/lib/dossierChecklistGenerale.ts) — remise à zéro à
// chaque nouvelle signature pour repartir propre au prochain tour.
export type DossierChecklistCoche = {
  id: string;
  client_id: string;
  item_code: string;
  coche_par_nom: string;
  coche_par_id: string | null;
  updated_at: string;
};

// Code de réduction/promo ajouté par la Direction (onglet Direction) —
// consultable en lecture seule par l'équipe (HELP > Codes promo) pour
// vérifier qu'un code donné par un client est valide.
export type CodePromo = {
  id: string;
  code: string;
  description: string;
  actif: boolean;
  created_at: string;
};

// Rapport d'incident : réclamation, souci de communication, problème
// pendant une activité — visible via une icône sur la fiche client dès
// qu'il y en a un (voir IncidentsModal), pour ne plus le laisser invisible
// dans kommo_resume une fois le client confirmé.
export type Incident = {
  id: string;
  client_id: string;
  titre: string;
  details: string;
  date_incident: string | null;
  statut: "Ouvert" | "Résolu";
  par: string;
  created_at: string;
  updated_at: string;
};

export type Paiement = {
  id: string;
  client_id: string;
  montant: number;
  mode: string;
  date: string | null;
  created_at: string;
};

export type Client = {
  id: string;
  nom: string;
  // true dès qu'une personne modifie le nom depuis le CRM (updateClientById/
  // addClient, AppShell.tsx) — le webhook Kommo ne réécrase alors plus jamais
  // le nom, quel que soit ce qu'envoie Kommo ensuite (voir migration 0145).
  nom_verrouille: boolean;
  canal: string;
  canal_autre: string;
  // Second canal optionnel — certains clients arrivent par deux canaux à la
  // fois (ex. WhatsApp + Email, WhatsApp + Instagram). Vide si un seul canal.
  canal_secondaire: string;
  canal_secondaire_autre: string;
  // Pseudo Instagram/TikTok du second canal — distinct de pseudo_contact
  // (celui du canal principal), pour ne jamais écraser l'un par l'autre
  // quand les deux canaux sont Instagram/TikTok.
  pseudo_contact_secondaire: string;
  // Troisième canal optionnel — même principe que canal_secondaire, pour le
  // cas plus rare où un client arrive par trois canaux à la fois. Vide si
  // inutilisé.
  canal_tertiaire: string;
  canal_tertiaire_autre: string;
  pseudo_contact_tertiaire: string;
  pseudo_contact: string;
  // Deuxième pseudo Instagram/TikTok, jamais obligatoire.
  pseudo_contact_2: string;
  relation_grace_a: string;
  relation_autre: string;
  statut: string;
  telephone: string;
  // Deuxième numéro WhatsApp, jamais obligatoire (ex. couple qui alterne,
  // numéro local en plus du numéro d'origine).
  telephone_2: string;
  email: string;
  // Deuxième email, jamais obligatoire.
  email_2: string;
  // Adresse PayPal du client — collée une seule fois, jamais retapée de
  // mémoire, puis réutilisée automatiquement à chaque remboursement.
  paypal_email: string;
  hotel: string;
  chambre: string;
  // "hotel" (par défaut) ou "airbnb" — remplace la ligne Hôtel/Chambre par
  // Airbnb + adresse/GPS + appartement/bâtiment quand c'est "airbnb".
  type_hebergement: string;
  airbnb_adresse: string;
  airbnb_appartement: string;
  airbnb_building: string;
  date_debut: string | null;
  date_fin: string | null;
  adultes: number;
  enfants: number;
  ages_enfants: string;
  bebes: number;
  ages_bebes: string;
  ages_bebes_unite: "ans" | "mois";
  ados_presents: boolean;
  ages_ados: string;
  passeport_photos: string[];
  infos_manquantes: string[];
  info_manquante_autre: string;
  commentaires: string;
  solde_montant: number;
  // Montant réellement reçu pour le solde, quand il diffère de ce qui était
  // attendu (frais PayPal notamment) — même principe que
  // acompte_montant/acompte_montant_prevu, mais sans toucher solde_montant
  // (qui reste toujours le total du séjour au moment du règlement, utilisé
  // pour détecter une activité ajoutée après coup). 0 = jamais renseigné.
  solde_montant_recu: number;
  solde_entre_proches_oublie: boolean;
  // Dernier "montant à payer" (reste à régler pour tout le séjour, pas le
  // prix d'une seule activité) copié/communiqué via le bloc équipe Égypte ou
  // le message pick-up client, pour l'activité de collecte pas encore
  // réglée — sert à détecter si ce montant a changé depuis sans que
  // personne n'ait prévenu qui l'a déjà communiqué (voir
  // MontantCommuniqueAlertModal). null = jamais communiqué.
  montant_communique_montant: number | null;
  montant_communique_le: string | null;
  montant_communique_par_nom: string;
  montant_communique_activite_id: string | null;
  montant_communique_activite_nom: string;
  // Horodatage exact (date + heure) de l'encaissement PayPal du solde — même
  // principe que acompte_encaisse_ts ; solde_date reste une simple date.
  solde_encaisse_ts: string | null;
  solde_mode: string;
  solde_date: string | null;
  solde_paye: boolean;
  solde_activite_id: string | null;
  solde_rdv_heure: string;
  solde_rdv_lieu: string;
  solde_assigne_a: string;
  paiement_type: string;
  // Premier choix jamais fait pour ce dossier — figé dès la première fois
  // où paiement_type est renseigné, jamais réécrit ensuite. Sert à toujours
  // pouvoir voir ce qui avait été convenu au départ même si paiement_type
  // change en cours de route (déverrouillé pour tout le monde, voir
  // PaiementsStep) — le changement lui-même est aussi tracé dans
  // l'historique du dossier (activity_log).
  paiement_type_prevu: string;
  paiement_integral_mode: string;
  solde_rdv_valide: boolean;
  solde_rdv_finalise: boolean;
  // Frais de carte bancaire (3 %) encaissés en plus du solde quand le RDV
  // paiement est réglé au terminal de l'agence (migration 0231). Jamais
  // ajoutés au prix d'une activité : ils sortent en ligne séparée du
  // résumé des paiements pour que le CA des activités reste juste.
  // 0 = espèces, ou RDV enregistré avant cette colonne.
  solde_frais_cb: number;
  // Règlement "de reprise" : activité ajoutée après que le solde ait déjà
  // été entièrement réglé — suit son propre paiement, indépendant de
  // solde_paye/solde_mode/solde_activite_id (voir repriseActiviteCible et
  // le pop-up dédié dans PaiementsStep). reprise_montant à 0 = rien en
  // attente.
  reprise_montant: number;
  reprise_mode: string;
  reprise_activite_id: string | null;
  // Chaque activité explicitement reliée à la reprise en cours (une par
  // pop-up confirmé, voir confirmerReprise dans ClientDetail.tsx) — permet
  // d'afficher "En attente" sur TOUTES les activités concernées, pas
  // seulement reprise_activite_id (la dernière), quand plusieurs activités
  // composent le même montant en attente (voir repriseActivitesCibles).
  reprise_activite_ids: string[];
  // Répartition réelle quand reprise_mode = "Modes différents" (paiement
  // mixte €+EGP) — même principe que solde_mixte_eur/solde_mixte_egp,
  // reprise_montant reste le total dû en € indépendamment de ces deux
  // champs (voir migration 0128).
  reprise_mixte_eur: number;
  reprise_mixte_egp: number;
  egp_taux: number;
  egp_montant: number;
  // Paiement "mixte" du solde à l'activité (une partie en €, une partie en
  // EGP, ex. 200€ + 1200 EGP) — deux montants indépendants, PAS liés par un
  // taux comme egp_taux/egp_montant (le client choisit la répartition, ce
  // n'est pas une simple conversion d'un seul montant total). Remplis
  // seulement quand paiement_integral_mode === "activite_mixte" (voir
  // mixteModal dans PaiementResteFlow). solde_mode devient alors "Modes
  // différents", déjà géré par paiementStatutKey (resa.ts).
  solde_mixte_eur: number;
  solde_mixte_egp: number;
  // Pendant équivalent EGP de l'acompte, seulement rempli quand
  // acompte_mode est "Espèces EGP" — egp_taux/egp_montant ci-dessus ne
  // concernent que le solde (voir egpModal dans PaiementResteFlow).
  acompte_egp_montant: number;
  acompte_montant: number;
  acompte_mode: string;
  acompte_valide: boolean;
  acompte_paye: boolean;
  acompte_date_encaissement: string | null;
  // Horodatage précis (avec l'heure) du rattachement automatique d'un
  // paiement PayPal — rempli seulement par ce flux-là (voir AppShell,
  // rattacherPaypal). Une saisie manuelle de l'encaissement n'a pas
  // d'heure fiable, donc ce champ reste vide dans ce cas.
  acompte_encaisse_ts: string | null;
  // Coché quand le client a envoyé l'acompte PayPal sans utiliser "Entre
  // proches" — des frais sont alors déduits, donc le montant réellement
  // reçu (acompte_montant, mis à jour au même moment) est inférieur au
  // montant prévu. Affiché comme note sur la carte acompte une fois coché.
  acompte_entre_proches_oublie: boolean;
  // Montant initialement prévu pour l'acompte, figé au moment de "Valider"
  // — jamais modifié ensuite, contrairement à acompte_montant qui devient
  // le montant réellement reçu si ajusté à l'encaissement. Sert à afficher
  // l'écart ("135€ au lieu de X€"), null pour les dossiers créés avant
  // cette fonctionnalité (pas d'écart affiché dans ce cas).
  acompte_montant_prevu: number | null;
  au_revoir_envoye: boolean;
  au_revoir_envoye_le: string | null;
  // Qui a envoyé le message "au revoir" — pour le rappel personnel
  // (PersonalNudgeAlert). Rempli à partir de maintenant seulement.
  au_revoir_envoye_par_id: string | null;
  au_revoir_envoye_par_nom: string;
  avis_envoye: boolean;
  avis_envoye_le: string | null;
  // Idem pour la demande d'avis Google.
  avis_envoye_par_id: string | null;
  avis_envoye_par_nom: string;
  avis_statut: "À demander" | "À ne pas demander" | "Déjà publié";
  avis_ne_pas_demander_le: string | null;
  tags: string[];
  prochain_appel_date: string | null;
  prochain_appel_heure: string;
  prochain_appel_fuseau: "france" | "egypte";
  prochain_appel_plateforme: string;
  prochain_appel_confirme: boolean;
  dernier_contact_date: string | null;
  nb_relances: number;
  // Qui a fait cette dernière relance — pour le pop-up personnel de rappel
  // (RelanceNudgeAlert). Rempli à partir de maintenant seulement.
  dernier_contact_par_id: string | null;
  dernier_contact_par_nom: string;
  kommo_contact_id: number | null;
  kommo_lead_id: number | null;
  kommo_pipeline_status_id: number | null;
  kommo_pipeline_status_nom: string;
  kommo_last_client_message_at: string | null;
  kommo_last_team_reply_at: string | null;
  kommo_last_team_reply_par: string;
  attente_ack_at: string | null;
  kommo_premier_echange_le: string | null;
  kommo_synced_at: string | null;
  kommo_resume: string;
  kommo_sejour_debut_estime: string | null;
  kommo_sejour_fin_estime: string | null;
  kommo_hotel_estime: string;
  kommo_nb_adultes_estime: number | null;
  kommo_nb_enfants_estime: number | null;
  kommo_ages_enfants_estime: string;
  kommo_activites_interet: string;
  kommo_activites_a_eviter: string;
  kommo_extraction_updated_at: string | null;
  kommo_demande_infos_envoyee_le: string | null;
  kommo_programme_envoye_resume: string;
  kommo_etape_detectee: string;
  annulation_raison: string;
  annulation_date: string | null;
  doublon_possible_id: string | null;
  doublon_traite: boolean;
  confirmation_a_traiter: boolean;
  confirmation_assignee_a: string | null;
  confirmation_assignee_a_le: string | null;
  // Copie de secours automatique vers Notion (Mélanie, 2026-09-20) :
  // mémorise la page Notion déjà créée pour ce client, pour mettre à jour
  // plutôt que dupliquer à chaque exécution du job.
  notion_page_id: string | null;
  notion_synced_at: string | null;
  created_at: string;
  updated_at: string;
};

export const EMPTY_CLIENT: Omit<Client, "id" | "created_at" | "updated_at"> = {
  nom: "",
  nom_verrouille: false,
  canal: "WhatsApp",
  canal_autre: "",
  canal_secondaire: "",
  canal_secondaire_autre: "",
  pseudo_contact_secondaire: "",
  canal_tertiaire: "",
  canal_tertiaire_autre: "",
  pseudo_contact_tertiaire: "",
  pseudo_contact: "",
  pseudo_contact_2: "",
  // Jamais un canal par défaut (ex. "Instagram") : une employée qui oublie
  // de le changer fausserait les statistiques d'acquisition pour tout le
  // monde — laissé vide, signalé comme info manquante (voir
  // infosManquantes.ts) jusqu'à ce qu'il soit explicitement choisi.
  // Migration 0125 confirmée exécutée (colonne accepte "" et "Groupe
  // Facebook") avant de remettre cette valeur.
  relation_grace_a: "",
  relation_autre: "",
  statut: "Prospect",
  telephone: "",
  telephone_2: "",
  email: "",
  email_2: "",
  paypal_email: "",
  hotel: "",
  chambre: "",
  type_hebergement: "hotel",
  airbnb_adresse: "",
  airbnb_appartement: "",
  airbnb_building: "",
  date_debut: null,
  date_fin: null,
  adultes: 0,
  enfants: 0,
  ages_enfants: "",
  bebes: 0,
  ages_bebes: "",
  ages_bebes_unite: "ans",
  ados_presents: false,
  ages_ados: "",
  passeport_photos: [],
  infos_manquantes: [],
  info_manquante_autre: "",
  commentaires: "",
  solde_montant: 0,
  solde_montant_recu: 0,
  solde_entre_proches_oublie: false,
  montant_communique_montant: null,
  montant_communique_le: null,
  montant_communique_par_nom: "",
  montant_communique_activite_id: null,
  montant_communique_activite_nom: "",
  solde_encaisse_ts: null,
  solde_mode: "Espèces EUR",
  solde_date: null,
  solde_paye: false,
  solde_activite_id: null,
  solde_rdv_heure: "",
  solde_rdv_lieu: "",
  solde_assigne_a: "",
  paiement_type: "",
  paiement_type_prevu: "",
  paiement_integral_mode: "",
  solde_rdv_valide: false,
  solde_rdv_finalise: false,
  solde_frais_cb: 0,
  reprise_montant: 0,
  reprise_mode: "",
  reprise_activite_id: null,
  reprise_activite_ids: [],
  reprise_mixte_eur: 0,
  reprise_mixte_egp: 0,
  egp_taux: 0,
  egp_montant: 0,
  solde_mixte_eur: 0,
  solde_mixte_egp: 0,
  acompte_egp_montant: 0,
  acompte_montant: 0,
  acompte_mode: "PayPal",
  acompte_valide: false,
  acompte_paye: false,
  acompte_date_encaissement: null,
  acompte_encaisse_ts: null,
  acompte_entre_proches_oublie: false,
  acompte_montant_prevu: null,
  au_revoir_envoye: false,
  au_revoir_envoye_le: null,
  au_revoir_envoye_par_id: null,
  au_revoir_envoye_par_nom: "",
  avis_envoye: false,
  avis_envoye_le: null,
  avis_envoye_par_id: null,
  avis_envoye_par_nom: "",
  avis_statut: "À demander",
  avis_ne_pas_demander_le: null,
  tags: [],
  prochain_appel_date: null,
  prochain_appel_heure: "",
  prochain_appel_fuseau: "france",
  prochain_appel_plateforme: "",
  prochain_appel_confirme: false,
  dernier_contact_date: null,
  nb_relances: 0,
  dernier_contact_par_id: null,
  dernier_contact_par_nom: "",
  kommo_contact_id: null,
  kommo_lead_id: null,
  kommo_pipeline_status_id: null,
  kommo_pipeline_status_nom: "",
  kommo_last_client_message_at: null,
  kommo_last_team_reply_at: null,
  kommo_last_team_reply_par: "",
  attente_ack_at: null,
  kommo_premier_echange_le: null,
  kommo_synced_at: null,
  kommo_resume: "",
  kommo_sejour_debut_estime: null,
  kommo_sejour_fin_estime: null,
  kommo_hotel_estime: "",
  kommo_nb_adultes_estime: null,
  kommo_nb_enfants_estime: null,
  kommo_ages_enfants_estime: "",
  kommo_activites_interet: "",
  kommo_activites_a_eviter: "",
  kommo_extraction_updated_at: null,
  kommo_demande_infos_envoyee_le: null,
  kommo_programme_envoye_resume: "",
  kommo_etape_detectee: "",
  annulation_raison: "",
  annulation_date: null,
  doublon_possible_id: null,
  doublon_traite: false,
  confirmation_a_traiter: false,
  confirmation_assignee_a: null,
  confirmation_assignee_a_le: null,
  notion_page_id: null,
  notion_synced_at: null,
};

export type UserShift = {
  user_id: string;
  shift_debut: string;
  shift_fin: string;
  updated_at: string;
};

export type Profile = {
  id: string;
  role: "direction" | "equipe";
  email: string;
  prenom: string;
  // Dernier signal d'activité dans le CRM (pas Kommo) — pour le rapport
  // Manager > Gestion équipe. Mis à jour par un heartbeat régulier tant que
  // l'appli reste ouverte, pas à chaque action.
  derniere_activite_le: string | null;
  // Compte Kommo de l'employée (chacune a le sien) — sert à attribuer les
  // messages sortants Kommo à la bonne employée pour le temps de réponse.
  kommo_user_id: number | null;
  // Équipe Égypte (Hossam, Bodé) : accès différent d'une personne à l'autre,
  // pas un simple rôle binaire — voir migration 0092.
  // nav_masque : clés d'onglets (Mode) cachées dans la sidebar.
  nav_masque: string[];
  // suivis_visibles : sous-onglets Suivis autorisés (null = tous, comme pour
  // les comptes existants).
  suivis_visibles: string[] | null;
};

// Un échange client→équipe apparié côté Kommo (message entrant suivi du
// prochain message sortant), calculé par /api/cron/kommo-response-times —
// jamais en direct depuis le navigateur (limite Kommo : 7 requêtes/s).
export type KommoReponseEmploye = {
  id: string;
  kommo_event_id: string;
  client_id: string | null;
  kommo_lead_id: number;
  kommo_user_id: number;
  employe_id: string | null;
  employe_nom: string;
  message_client_at: string;
  reponse_at: string;
  delai_secondes: number;
  created_at: string;
};

export type PlanningShift = {
  id: string;
  user_id: string;
  date: string;
  shift_debut: string;
  shift_fin: string;
  // Deuxième plage optionnelle pour un horaire "coupé" (ex. 9h30-12h00 puis
  // 15h00-20h00, avec une vraie absence entre les deux) — vides = pas de
  // coupure ce jour-là. Voir migration 0144.
  shift2_debut: string;
  shift2_fin: string;
  statut: "travail" | "conge" | "repos" | "superviseur" | "recup";
  // Petite note libre sur une exception ponctuelle (ex. "OFF habituel
  // décalé", "Récup samedi 19") — affichée en icône sur la carte du shift.
  note: string;
  created_at: string;
  updated_at: string;
};

export type SemaineTypeShift = {
  id: string;
  semaine: "A" | "B";
  user_id: string;
  jour: string;
  statut: "travail" | "conge" | "repos" | "superviseur" | "recup";
  shift_debut: string;
  shift_fin: string;
  created_at: string;
  updated_at: string;
};

export type Conge = {
  id: string;
  user_id: string;
  date_debut: string;
  date_fin: string;
  motif: string;
  statut: "En attente" | "Validé" | "Refusé";
  created_at: string;
};

// Fiche employé (conditions d'emploi) et historique des salaires versés —
// Direction uniquement, voir migration 0169.
export type EmployeFiche = {
  user_id: string;
  conditions_emploi: string;
  updated_at: string;
};

export type EmployeSalaire = {
  id: string;
  user_id: string;
  // Vraie date de versement — pas de règle "un par mois" : une avance et un
  // solde peuvent tomber le même mois, un versement peut couvrir le reste
  // d'un mois précédent + le mois en cours (voir migration 0170).
  date_versement: string;
  montant: number;
  note: string;
  created_at: string;
};

export type ClientHotel = {
  id: string;
  client_id: string;
  ordre: number;
  nom: string;
  ville: string;
  chambre: string;
  date_arrivee: string | null;
  date_depart: string | null;
  created_at: string;
};

export type KommoWebhookEvent = {
  id: string;
  event_type: string;
  payload: unknown;
  client_id: string | null;
  error: string | null;
  created_at: string;
};

export type HotelReference = {
  id: string;
  nom: string;
  ville: string;
  sur_hurghada: boolean;
  created_at: string;
  updated_at: string;
};

export type TransfertTaxe = {
  id: string;
  ville: string;
  nb_adultes_min: number | null;
  nb_adultes_max: number | null;
  nb_enfants_min: number | null;
  nb_enfants_max: number | null;
  nb_total_min: number | null;
  nb_total_max: number | null;
  montant: number | null;
  note: string;
  label: string;
  ordre: number;
  created_at: string;
  updated_at: string;
};

export type InfoManquanteOption = {
  id: string;
  label: string;
  created_at: string;
};

// Arbre d'aide de la messagerie (BRIEF_MESSAGERIE.md, migration 0185) —
// "des données, pas du code" : Mélanie ajoute une branche depuis le CRM
// (Aide > Arbre d'aide) sans déploiement. 'donnee' n'est résolu que côté
// vitrine, dans l'espace client où ces infos existent (jamais sur une
// fiche publique avant réservation).
export type ArbreNoeud = {
  id: string;
  parent_id: string | null;
  libelle: string;
  // "interactif" pose une question et attend une réponse avant de
  // pouvoir répondre (hotel_zone, choix_ile, planning_sejour) — logique
  // câblée côté vitrine, pas éditable comme un texte (BRIEF_MESSAGERIE.md
  // §4, 2026-11-06).
  type_reponse: "menu" | "texte" | "donnee" | "interactif";
  source: string;
  reponse_texte: string;
  // Suites proposées après la réponse — un réseau, pas une arborescence
  // : peuvent pointer n'importe où dans l'arbre, pas seulement vers des
  // enfants (BRIEF_MESSAGERIE.md, 2026-11-06).
  suites: string[];
  ordre: number;
  actif: boolean;
  created_at: string;
  updated_at: string;
};

// Escalade d'un parcours dans l'arbre d'aide — rattachée au client si
// connu (espace client), sinon à des coordonnées saisies à la volée
// (visiteur anonyme sur une fiche publique). Voir migration 0186.
export type MessagerieConversation = {
  id: string;
  client_id: string | null;
  nom: string;
  email: string;
  telephone: string;
  // Jeton anonyme de navigateur (partagé avec les favoris côté vitrine) —
  // permet au visiteur de retrouver son fil sans jamais donner de
  // coordonnées pour pouvoir y répondre. Voir migration 0196,
  // BRIEF_MESSAGERIE.md §1 ter.
  jeton: string;
  catalogue_item_id: string | null;
  chemin_parcouru: string;
  statut: "nouvelle" | "traitee";
  created_at: string;
};

export type MessagerieMessage = {
  id: string;
  conversation_id: string;
  auteur: "client" | "equipe";
  contenu: string;
  // Lu par la cliente — alimente le badge "réponse non lue" de la bulle
  // de contact côté vitrine (migration 0196).
  lu: boolean;
  created_at: string;
};

export type PaypalPaiement = {
  id: string;
  transaction_id: string;
  montant: number;
  devise: string;
  frais: number;
  montant_net: number;
  // Part des frais PayPal prise en charge par l'agence (migration 0237).
  // 0 = frais à la charge de la cliente, comme avant. Jamais recalculé à
  // l'affichage : c'est la trace du geste, et ce qu'il coûte à l'agence.
  frais_offerts: number;
  entre_proches: boolean | null;
  payeur_nom: string;
  payeur_email: string;
  paypal_recu_le: string;
  rattache_client_id: string | null;
  rattache_par: string;
  rattache_at: string | null;
  masque: boolean;
  created_at: string;
};

export type CarteCadeau = {
  id: string;
  code: string;
  montant_initial: number;
  montant_restant: number;
  statut: "Non utilisée" | "Partiellement utilisée" | "Utilisée";
  destinataire_nom: string;
  acheteur_nom: string;
  acheteur_email: string;
  acheteur_telephone: string;
  theme: string;
  message_personnel: string;
  paypal_order_id: string;
  date_expiration: string | null;
  utilise_par: string;
  utilise_at: string | null;
  created_at: string;
  destinataire_email: string;
  date_envoi: string | null;
  envoi_statut: "en_attente" | "envoye";
  envoi_mode: "moi_meme" | "programmee";
  envoye_at: string | null;
  send_token: string;
  acheteur_email_envoye_at: string | null;
  paiement_mode: string;
};

export type CarteCadeauUtilisation = {
  id: string;
  carte_cadeau_id: string;
  montant: number;
  note: string;
  cree_par: string;
  created_at: string;
};

export type BusEscalation = {
  id: string;
  client_id: string;
  client_nom: string;
  reservation_id: string | null;
  nom_activite: string;
  employe_id: string;
  employe_nom: string;
  statut: "en_attente" | "validee" | "refusee";
  resolu_par: string | null;
  resolu_par_nom: string;
  resolu_message: string;
  resolu_at: string | null;
  created_at: string;
};

export type JourEscalation = {
  id: string;
  client_id: string;
  client_nom: string;
  reservation_id: string | null;
  nom_activite: string;
  date_choisie: string | null;
  jour_choisi: string;
  jours_disponibles: string[];
  employe_id: string;
  employe_nom: string;
  statut: "en_attente" | "validee" | "refusee";
  resolu_par: string | null;
  resolu_par_nom: string;
  resolu_message: string;
  resolu_at: string | null;
  created_at: string;
};

// Remarque privée de Sylvie/Direction à une employée (ex : trop de flyers
// envoyés, réponse pas assez soignée avec un client) — pensée pour éviter
// la confrontation en personne : seule l'employée visée la voit, à sa
// prochaine connexion.
export type RemarqueEmployee = {
  id: string;
  employe_id: string;
  employe_nom: string;
  auteur_id: string | null;
  auteur_nom: string;
  message: string;
  client_id: string | null;
  client_nom: string;
  lu: boolean;
  lu_at: string | null;
  created_at: string;
};

// Vérification (par Sylvie/Direction) que l'employée a bien informé le
// client de vérifier la localisation de son hôtel à Assouan (rive vs
// île/presqu'île/Village Nubien, navette bateau à réserver auprès de
// l'hôtel) — contrairement à BusEscalation/JourEscalation, tant que ce
// n'est pas "validee" l'activité ne peut pas être confirmée.
export type AssouanVerification = {
  id: string;
  client_id: string;
  client_nom: string;
  reservation_id: string;
  nom_activite: string;
  employe_id: string;
  employe_nom: string;
  statut: "en_attente" | "validee" | "refusee";
  resolu_par: string | null;
  resolu_par_nom: string;
  resolu_message: string;
  resolu_at: string | null;
  created_at: string;
};

// L'employée a validé un acompte sous le minimum requis pour "Le Caire en
// avion" (billet acheté immédiatement, non remboursable — voir
// acompteMinimumCaireEnAvion dans resa.ts) malgré l'alerte affichée —
// jamais bloquant, juste un signal pour Sylvie/Direction. Pas de statut
// validee/refusee comme BusEscalation/JourEscalation : rien à trancher,
// juste à prendre connaissance (vu/vu_par_nom).
export type AcompteAlerte = {
  id: string;
  client_id: string;
  client_nom: string;
  reservation_id: string | null;
  nom_activite: string;
  montant_minimum: number;
  montant_saisi: number;
  employe_id: string;
  employe_nom: string;
  vu: boolean;
  vu_par_nom: string;
  vu_at: string | null;
  created_at: string;
};

export type CatalogueModificationRequest = {
  id: string;
  catalogue_item_ids: string[];
  catalogue_item_noms: string[];
  type_modification: "Tarif" | "Horaire" | "Programme" | "Autre";
  autre_detail: string;
  explication: string;
  demandeur_id: string;
  demandeur_nom: string;
  statut: "En attente" | "Traité";
  created_at: string;
};

// Demande de correction d'une tranche de taxe de transfert — même
// mécanisme que CatalogueModificationRequest (page en lecture seule pour
// l'équipe, la Direction valide/applique le changement).
export type TransfertTaxeModificationRequest = {
  id: string;
  transfert_taxe_id: string | null;
  ville: string;
  tranche_label: string;
  explication: string;
  demandeur_id: string;
  demandeur_nom: string;
  statut: "En attente" | "Traité";
  created_at: string;
};
