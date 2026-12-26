-- Nouvelle activité catalogue, placeholder : Assouan en avion.
-- Brief Mélanie, 2026-12-12 : "[DÉTAILS À COMPLÉTER : programme, inclus et
-- non inclus, tarifs adulte, enfant et bébé, jours, horaires]".
--
-- ATTENTION : "Louxor en avion" (la deuxième activité demandée dans ce même
-- brief) EXISTE DÉJÀ dans le catalogue depuis le 2026-12-08
-- (slug louxor-en-avion, id fde81b57-e663-4729-a568-15639077554c, valide,
-- 240 €/190 €/60 €, guide francophone) — elle n'est PAS recréée ici pour
-- éviter un doublon. Son programme, ses jours et ses inclus/non-inclus
-- restent vides dans le CRM : à compléter sur la fiche existante, pas par
-- une nouvelle fiche.
--
-- Pour Assouan en avion : tous les champs factuels sont inconnus, laissés
-- à 0 / vide plutôt que d'inventer une valeur. valide = false tant que la
-- fiche n'est pas complétée par Mélanie.

insert into catalogue_activites (
  nom, categorie, tags, description,
  tarif_mode, pu_adulte, pu_enfant, pu_bebe,
  specificites, valide, slug
) values (
  'Assouan en avion',
  'Excursion',
  array['Culture','Assouan & Abu Simbel'],
  'Une journée de découverte d''Assouan, en avion plutôt qu''en route. FICHE INCOMPLÈTE : programme, tarifs, jours et horaires de vol à communiquer par Mélanie avant mise en ligne.',
  'personne', 0, 0, 0,
  'FICHE PLACEHOLDER — ne pas vendre ni annoncer de prix tant que non complétée et validée par Mélanie.',
  false,
  'assouan-en-avion'
);
