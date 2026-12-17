-- Délai minimum de réservation en ligne, configurable par activité
-- (demande de Mélanie, 2026-12-18). Remplace le J+2 codé en dur côté
-- site par deux réglages lus en base : le nombre de jours de battement
-- et l'heure limite (heure d'Égypte) après laquelle on bascule au jour
-- suivant. Par défaut : la veille jusqu'à 20h (delai=1, heure=20) —
-- c'était auparavant un J+2 partout, sans distinction par activité.
alter table catalogue_activites
  add column if not exists delai_reservation_jours integer not null default 1,
  add column if not exists delai_reservation_heure_limite integer not null default 20;

alter table catalogue_activites
  add constraint catalogue_activites_delai_reservation_jours_check
    check (delai_reservation_jours between 1 and 14),
  add constraint catalogue_activites_delai_reservation_heure_limite_check
    check (delai_reservation_heure_limite between 0 and 23);

comment on column catalogue_activites.delai_reservation_jours is
  'Nombre de jours de battement avant la date de départ la plus proche proposée en ligne (1 = la veille pour le lendemain, 2 = l''avant-veille, etc.)';
comment on column catalogue_activites.delai_reservation_heure_limite is
  'Heure limite (0-23, heure d''Égypte) : après cette heure, le délai ci-dessus s''applique à partir du lendemain plutôt que d''aujourd''hui.';

-- Le Caire 2 jours / Louxor 2 jours "déjà sur place" et yachts/catamarans
-- privés : la veille jusqu'à midi (pas 20h).
update catalogue_activites set delai_reservation_heure_limite = 12
where slug in (
  'le-caire-2-jours-deja-sur-place',
  'louxor-2-jours-deja-sur-place',
  'yacht-prive-grand-modele',
  'yacht-prive-petit-modele',
  'catamaran-prive-demi-journee-avec-1-ile-4h',
  'catamaran-prive-journee-complete-avec-1-ile'
);

-- Abu Simbel / Assouan en privé, Siwa, Désert Blanc, formules avec
-- billet d'avion, circuits de plusieurs jours, croisière sur le Nil :
-- 2 jours avant (= l'avant-veille à 20h, qui reste l'heure par défaut).
update catalogue_activites set delai_reservation_jours = 2
where slug in (
  'abu-simbel-excursion-d-une-journee-en-privatif-depuis-assouan',
  'assouan-excursion-d-une-journee-en-privatif-depuis-assouan',
  'assouan-abu-simbel-excursion-d-une-journee-en-privatif-depuis-assouan',
  'l-oasis-de-siwa-2-jours-et-1-nuit',
  'l-oasis-de-siwa-3-jours-et-2-nuits',
  'desert-blanc-2-jours-et-1-nuit',
  'desert-blanc-3-jours-et-2-nuits',
  'le-caire-en-avion',
  'louxor-en-avion',
  'billets-d-avion',
  'circuit-decouverte-mer-rouge-le-caire-louxor-hurghada',
  'circuit-merveilles-d-egypte-mer-rouge-le-caire-assouan-louxor-hurghada',
  'croisiere-au-fil-du-nil-de-assouan-vers-louxor-4-jours-et-3-nuits',
  'croisiere-au-fil-du-nil-de-louxor-vers-assouan-5-jours-et-4-nuits'
);
