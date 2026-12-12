-- Trace de la modification d'un pick-up déjà confirmé (ancienne heure, qui,
-- quand) — même style que montant_communique_*/au_revoir_envoye_* sur
-- clients, appliqué ici à reservations. Jamais renseigné à la première
-- saisie, seulement lors d'une correction ultérieure (demande de Mélanie,
-- 2026-12-11 : l'équipe en Égypte change souvent l'horaire après coup).
alter table reservations
  add column if not exists pickup_reel_precedent text not null default '',
  add column if not exists pickup_modifie_le timestamptz,
  add column if not exists pickup_modifie_par_nom text not null default '';
