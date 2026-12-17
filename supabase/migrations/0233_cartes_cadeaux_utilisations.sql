-- Corrige l'encodage casse de la colonne statut (contrainte ET defaut
-- enregistres avec des accents corrompus — "Non utilis√©e" au lieu de
-- "Non utilisée" — probablement un copier-coller mal encode lors de
-- l'application de la migration 0224 dans l'editeur SQL Supabase). Trouve
-- en testant un achat le 2026-12-17 : la rubrique Aide > Cartes cadeaux
-- affichait le badge de statut avec des caracteres casses.
alter table cartes_cadeaux drop constraint if exists cartes_cadeaux_statut_check;
alter table cartes_cadeaux alter column statut set default 'Non utilisée';
alter table cartes_cadeaux add constraint cartes_cadeaux_statut_check
  check (statut in ('Non utilisée', 'Partiellement utilisée', 'Utilisée'));

update cartes_cadeaux set statut = 'Non utilisée' where statut not in
  ('Non utilisée', 'Partiellement utilisée', 'Utilisée') and montant_restant = montant_initial;
update cartes_cadeaux set statut = 'Partiellement utilisée' where statut not in
  ('Non utilisée', 'Partiellement utilisée', 'Utilisée') and montant_restant > 0 and montant_restant < montant_initial;
update cartes_cadeaux set statut = 'Utilisée' where statut not in
  ('Non utilisée', 'Partiellement utilisée', 'Utilisée') and montant_restant <= 0;

-- Historique des utilisations d'une carte cadeau — jusqu'ici, marquer une
-- carte "partiellement utilisée" ecrasait simplement utilise_par/
-- utilise_at a chaque fois, sans garder trace des utilisations
-- precedentes. Une carte se depense en plusieurs fois (plusieurs
-- reservations), Melanie veut pouvoir retrouver chaque deduction — demande
-- du 2026-12-17 (reservations prises par WhatsApp avec le code de la
-- carte, l'equipe doit pouvoir chercher le code et deduire un montant a la
-- main). Journal en ajout seul (jamais modifie ni supprime) : la source de
-- verite du solde restant reste cartes_cadeaux.montant_restant, mis a jour
-- par l'appli en meme temps que chaque ligne d'historique est inseree.
create table if not exists cartes_cadeaux_utilisations (
  id uuid primary key default gen_random_uuid(),
  carte_cadeau_id uuid not null references cartes_cadeaux(id) on delete cascade,
  montant numeric not null,
  note text not null default '',
  cree_par text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists cartes_cadeaux_utilisations_carte_idx
  on cartes_cadeaux_utilisations (carte_cadeau_id, created_at desc);

alter table cartes_cadeaux_utilisations enable row level security;

create policy "team read cartes cadeaux utilisations" on cartes_cadeaux_utilisations
  for select to authenticated using (true);
create policy "team insert cartes cadeaux utilisations" on cartes_cadeaux_utilisations
  for insert to authenticated with check (true);

notify pgrst, 'reload schema';
