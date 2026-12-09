-- Cartes cadeaux vendues sur le site vitrine (carte-cadeau/, paiement
-- PayPal réel côté WordPress). Rubrique Aide > Cartes cadeaux : chaque
-- vente se journalise ici toute seule via la route webhook
-- /api/cartes-cadeaux/webhook (appelée par le script de la page après la
-- capture PayPal réussie) — l'équipe n'a jamais besoin de remplir cette
-- table à la main, seulement de cliquer pour marquer une carte comme
-- utilisée / partiellement utilisée, et indiquer le montant restant
-- (demande de Mélanie, 2026-12-09).
create table if not exists cartes_cadeaux (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  montant_initial numeric not null default 0,
  montant_restant numeric not null default 0,
  statut text not null default 'Non utilisée'
    check (statut in ('Non utilisée', 'Partiellement utilisée', 'Utilisée')),
  destinataire_nom text not null default '',
  acheteur_nom text not null default '',
  acheteur_email text not null default '',
  acheteur_telephone text not null default '',
  theme text not null default '',
  message_personnel text not null default '',
  paypal_order_id text not null default '',
  date_expiration date,
  -- Renseignés quand l'équipe clique pour marquer la carte utilisée ou
  -- partiellement utilisée (jamais remplis automatiquement).
  utilise_par text not null default '',
  utilise_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists cartes_cadeaux_code_key on cartes_cadeaux (code);
create unique index if not exists cartes_cadeaux_paypal_order_id_key
  on cartes_cadeaux (paypal_order_id) where paypal_order_id <> '';
create index if not exists cartes_cadeaux_created_at_idx
  on cartes_cadeaux (created_at desc);

alter table cartes_cadeaux enable row level security;

-- Écriture (insert) réservée au service role (route webhook) : l'équipe ne
-- remplit jamais cette table à la main, seulement statut/montant_restant.
create policy "team read cartes cadeaux" on cartes_cadeaux
  for select to authenticated using (true);
create policy "team update cartes cadeaux" on cartes_cadeaux
  for update to authenticated using (true);

notify pgrst, 'reload schema';
