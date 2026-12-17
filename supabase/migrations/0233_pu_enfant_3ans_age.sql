-- Tranche d'âge libre pour le tarif "enfant 3 ans" du catalogue (demande de
-- Mélanie, 2026-12-18) : ce tarif était jusqu'ici toujours interprété comme
-- "2-3 ans" (ou "4-7 ans" pour les montgolfières) en dur dans le code, sans
-- aucun champ pour le personnaliser — impossible de saisir "3 à 4 ans"
-- (Assouan en avion) alors que pu_adulte/pu_enfant/pu_bebe ont chacun leur
-- propre champ "_age" libre depuis longtemps. Vide par défaut : le code
-- retombe alors sur l'ancien comportement (2-3 ans / 4-7 ans montgolfière),
-- donc aucune activité existante n'est affectée tant que ce champ n'est pas
-- rempli.
alter table catalogue_activites
  add column if not exists pu_enfant_3ans_age text not null default '';

comment on column catalogue_activites.pu_enfant_3ans_age is
  'Tranche d''âge affichée pour le tarif pu_enfant_3ans, ex. "3 à 4 ans" — vide = repli sur le libellé par défaut (2-3 ans, ou 4-7 ans pour les montgolfières).';

update catalogue_activites
set pu_enfant_3ans_age = '3 à 4 ans'
where id = '78872edd-8c27-434c-aaa1-504a4ccfa57e'; -- Assouan en avion
