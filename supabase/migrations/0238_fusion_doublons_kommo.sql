-- Fusion carte prospect → dossier client confirmé (doublons Kommo).
--
-- Contexte : un dossier confirmé créé via "+ Nouveau client" ne porte pas
-- le lead Kommo du prospect correspondant. Les deux fiches cohabitent, la
-- carte prospect reste comptée dans "Prospects à relancer", et chaque
-- message entrant la fait revivre. La fusion déplace le lead Kommo sur le
-- dossier confirmé et archive la carte prospect — jamais de suppression.
--
-- Deux colonnes de traçabilité sur clients, et un journal pour pouvoir
-- annuler une fusion faite par erreur.

alter table clients add column if not exists fusionne_dans_id uuid references clients(id) on delete set null;
alter table clients add column if not exists fusionne_le timestamptz;

comment on column clients.fusionne_dans_id is
  'Fiche qui a absorbé celle-ci (fusion de doublon). La fiche reste en base, statut "Client annulé".';

create index if not exists clients_fusionne_dans_id_idx
  on clients (fusionne_dans_id) where fusionne_dans_id is not null;

-- Journal des fusions : ce qui a été copié et ce que valait la fiche
-- archivée avant, pour revenir en arrière sans deviner.
create table if not exists fusions_doublons (
  id uuid primary key default gen_random_uuid(),
  prospect_id uuid not null references clients(id) on delete cascade,
  client_id uuid not null references clients(id) on delete cascade,
  -- Les champs effectivement recopiés sur le dossier confirmé (il était
  -- vide pour chacun d'eux) : {colonne: valeur}.
  champs_copies jsonb not null default '{}'::jsonb,
  -- L'état de la carte prospect juste avant archivage (statut, lead,
  -- contact), de quoi la remettre exactement comme elle était.
  prospect_avant jsonb not null default '{}'::jsonb,
  origine text not null default 'manuelle',
  auteur text not null default '',
  annulee_le timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists fusions_doublons_client_id_idx on fusions_doublons (client_id);
create index if not exists fusions_doublons_prospect_id_idx on fusions_doublons (prospect_id);

alter table fusions_doublons enable row level security;

-- Même politique que les autres tables de travail de l'équipe
-- (cartes_cadeaux_utilisations, 0233) : lecture et écriture pour les
-- membres connectés. Pas de delete : un journal ne s'efface pas, une
-- fusion annulée est horodatée dans annulee_le.
create policy "team read fusions doublons" on fusions_doublons
  for select to authenticated using (true);
create policy "team insert fusions doublons" on fusions_doublons
  for insert to authenticated with check (true);
create policy "team update fusions doublons" on fusions_doublons
  for update to authenticated using (true) with check (true);

notify pgrst, 'reload schema';
