-- Snapshot de la tranche d'âge "enfant 3 ans" sur la réservation, au même
-- titre que pu_enfant_3ans lui-même (demande de Mélanie, 2026-12-18, suite
-- à la migration 0233 côté catalogue) — pour que le détail de prix et le
-- bon de confirmation envoyé au client affichent la vraie tranche
-- ("3 à 4 ans" sur Assouan en avion) plutôt que le générique "Enfant 3 ans".
alter table reservations
  add column if not exists pu_enfant_3ans_age text not null default '';

comment on column reservations.pu_enfant_3ans_age is
  'Snapshot de catalogue_activites.pu_enfant_3ans_age au moment de l''ajout de l''activité — voir migration 0233.';
