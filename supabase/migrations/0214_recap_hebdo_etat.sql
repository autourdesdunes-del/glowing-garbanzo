-- État hebdomadaire du récap de motivation (RecapHebdoAssistant.tsx) —
-- demande de Mélanie, 2026-11-30 : chaque lundi, Sylvie et Justine reçoivent
-- un récap de leur semaine passée (points, niveau, objectifs) en popup à
-- leur connexion ET par email à 8h. Une ligne par personne et par semaine
-- (semaine_debut = le lundi de la semaine EN COURS, pas celle recapée —
-- le récap porte sur les 7 jours précédents) pour savoir si le popup a déjà
-- été vu et si l'email a déjà été envoyé, et éviter les doublons si la
-- personne se reconnecte plusieurs fois ou si le cron tourne deux fois.
create table if not exists recap_hebdo_etat (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  semaine_debut date not null,
  popup_vu boolean not null default false,
  email_envoye boolean not null default false,
  unique (user_id, semaine_debut)
);

alter table recap_hebdo_etat enable row level security;

create policy "team read recap_hebdo_etat" on recap_hebdo_etat for select to authenticated using (true);
create policy "team insert recap_hebdo_etat" on recap_hebdo_etat for insert to authenticated with check (true);
create policy "team update recap_hebdo_etat" on recap_hebdo_etat for update to authenticated using (true);

notify pgrst, 'reload schema';
