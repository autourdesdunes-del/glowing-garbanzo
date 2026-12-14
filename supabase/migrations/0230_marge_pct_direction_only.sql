-- Même fuite que cout_reel (0025) mais sur catalogue_activites.marge_pct :
-- la policy "team read catalogue_activites" (0044) autorise tout compte
-- authentifié à lire marge_pct en SELECT * depuis le réseau (QuickAddClient
-- AppShell, AppShell:1136), alors que canSeeMargins ne masque la marge
-- qu'en React. On déplace la colonne dans une table à part protégée par
-- une policy réservée au rôle 'direction', même schéma que
-- reservation_couts (0025).

create table if not exists catalogue_activites_marge (
  id uuid primary key default gen_random_uuid(),
  activite_id uuid not null unique references catalogue_activites(id) on delete cascade,
  marge_pct numeric not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table catalogue_activites_marge enable row level security;

drop policy if exists "direction select marge" on catalogue_activites_marge;
create policy "direction select marge" on catalogue_activites_marge
  for select to authenticated
  using (exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'direction'));

drop policy if exists "direction insert marge" on catalogue_activites_marge;
create policy "direction insert marge" on catalogue_activites_marge
  for insert to authenticated
  with check (exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'direction'));

drop policy if exists "direction update marge" on catalogue_activites_marge;
create policy "direction update marge" on catalogue_activites_marge
  for update to authenticated
  using (exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'direction'))
  with check (exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'direction'));

drop policy if exists "direction delete marge" on catalogue_activites_marge;
create policy "direction delete marge" on catalogue_activites_marge
  for delete to authenticated
  using (exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'direction'));

create trigger catalogue_marge_set_updated_at before update on catalogue_activites_marge
  for each row execute function set_updated_at();

insert into catalogue_activites_marge (activite_id, marge_pct)
select id, marge_pct from catalogue_activites
on conflict (activite_id) do nothing;

alter table catalogue_activites drop column if exists marge_pct;

notify pgrst, 'reload schema';
