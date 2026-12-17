-- Disponibilité sur demande (demande de Mélanie, 2026-12-17) : certaines
-- activités (ex. "Certification plongée PADI Open Water") n'ont pas de
-- calendrier de départs fixes — le client doit pouvoir choisir n'importe
-- quelle date (dans la limite du délai de réservation existant), et la
-- demande doit arriver marquée comme non confirmée tant que l'équipe n'a
-- pas vérifié la disponibilité réelle (souvent avec Hossam).
alter table catalogue_activites
  add column if not exists disponibilite_sur_demande boolean not null default false;

update catalogue_activites
  set disponibilite_sur_demande = true
  where nom ilike '%certification%plong%padi%open water%';
