-- État hebdomadaire du récap direction (recapDirection.ts, cron
-- recap-direction-email) — demande de Mélanie, 2026-11-30 : un email perso
-- chaque lundi 8h avec ce qui avance / ce qui est en retard dans l'agence.
-- Une seule ligne par semaine (pas de user_id : un seul destinataire,
-- Mélanie) pour savoir si l'email a déjà été envoyé et éviter les doublons
-- si le cron est relancé la même semaine.
create table if not exists recap_direction_etat (
  id uuid primary key default gen_random_uuid(),
  semaine_debut date not null unique,
  email_envoye boolean not null default false
);

alter table recap_direction_etat enable row level security;

create policy "direction full access recap_direction_etat" on recap_direction_etat
  for all to authenticated
  using (exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'direction'))
  with check (exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'direction'));

notify pgrst, 'reload schema';
