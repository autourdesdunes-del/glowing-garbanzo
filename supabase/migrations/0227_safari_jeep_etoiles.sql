-- Nouvelle activité catalogue : Safari en jeep sous les étoiles (dîner barbecue).
-- Brief Mélanie, 2026-12-12.
--
-- Tarif : forfait par groupe (2 à 7 pers.), privé, avec un prix différent
-- selon le départ (Hurghada / El Gouna). Le modèle de tarif "groupe"
-- standard (prix_groupe_base + prix_groupe_extra1) suppose un supplément
-- linéaire par personne au-delà d'une base, ce qui ne correspond pas à des
-- paliers (250 → 300 → 350 €) qui plafonnent à partir de 4 personnes, ni à
-- deux villes de départ différentes. Comme pour "Safari Mix Quad/Buggy"
-- (déjà dans le catalogue), le détail complet va donc dans prix_groupe_note
-- (texte libre, affiché sur la fiche). En complément, les 6 tranches sont
-- aussi ajoutées dans catalogue_tarifs ("PU supplémentaire") : elles
-- apparaissent comme des chips cliquables dans l'assistant d'ajout
-- d'activité ("+ Forfait 2 pers. (départ Hurghada) (250 €)"), que l'équipe
-- peut ajouter directement comme unique ligne de la réservation (pu_adulte
-- et pu_enfant restent à 0, l'activité n'étant jamais vendue par personne).
--
-- Jours disponibles, prix enfant et langue du guide laissés vides : à
-- compléter par Mélanie. valide = false tant que la fiche n'est pas
-- complète (elle ne doit pas apparaître publiquement avant).

with new_item as (
  insert into catalogue_activites (
    nom,
    categorie,
    tags,
    description,
    tarif_mode,
    pu_adulte,
    pu_enfant,
    pu_bebe,
    prix_groupe_note,
    inclus_liste,
    options_supplementaires,
    non_inclus_liste,
    a_prevoir_liste,
    duree,
    horaire_approx,
    regle_annulation,
    slug,
    ordre,
    valide
  ) values (
    'Safari en jeep sous les étoiles (dîner barbecue)',
    'Excursion',
    array['Activités désert','Aventure'],
    'Une excursion privée en jeep au cœur du désert préservé, loin du tourisme de masse. On explore le Wadi Belya, une vallée cachée avec des palmiers, des acacias, des cours d''eau saisonniers et des lacs naturels au pied des montagnes, où l''on peut se baigner. Entre les montagnes de sable noir et blanc, on découvre une grotte, on grimpe jusqu''à de beaux points de vue, et on visite un village bédouin et son puits. Avec un peu de chance, on aperçoit des gazelles, des flamants roses ou des chameaux sauvages. Le soir, feu de camp avec thé bédouin et marshmallows, dîner barbecue, puis observation des étoiles loin de toute pollution lumineuse, avec des guides spécialistes en astronomie.',
    'groupe',
    0,
    0,
    0,
    'Forfait par groupe, toujours en privé. Départ Hurghada : 250 € (2 pers.) · 300 € (3 pers.) · 350 € (4 à 7 pers.). Départ El Gouna : 300 € (2 pers.) · 350 € (3 pers.) · 400 € (4 à 7 pers.). Au-delà de 7 personnes : prix à demander à Hossam.',
    array[
      'Transfert hôtel',
      'Safari en jeep privé',
      'Guides spécialistes en astronomie',
      'Coucher de soleil dans le désert',
      'Visite d''un village bédouin',
      'Feu de camp, thé bédouin et marshmallows',
      'Dîner barbecue',
      'Fruits frais et boissons sans alcool',
      'Observation des étoiles'
    ],
    '[{"nom":"Séance de yoga dans le désert","description":"Tarif à confirmer avec Mélanie","prix":0,"unite":"par_personne"}]'::jsonb,
    array['Pourboires','Photos et vidéos'],
    array[
      'Maillot de bain et serviette (baignade possible dans les lacs)',
      'Chaussures fermées',
      'Une veste pour la soirée'
    ],
    'Environ 7h',
    'Hiver : prise en charge vers 12h30 / Été : prise en charge vers 13h30',
    'hurghada_24h',
    'safari-jeep-etoiles',
    60,
    false
  )
  returning id
)
insert into catalogue_tarifs (catalogue_item_id, label, pu)
select id, label, pu from new_item, (values
  ('Forfait 2 pers. (départ Hurghada)', 250),
  ('Forfait 3 pers. (départ Hurghada)', 300),
  ('Forfait 4 à 7 pers. (départ Hurghada)', 350),
  ('Forfait 2 pers. (départ El Gouna)', 300),
  ('Forfait 3 pers. (départ El Gouna)', 350),
  ('Forfait 4 à 7 pers. (départ El Gouna)', 400)
) as t(label, pu);
