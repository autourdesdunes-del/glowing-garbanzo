-- Frais de carte bancaire d'un RDV paiement.
--
-- Quand le solde est réglé au terminal de l'agence, la banque prélève
-- 3 %, refacturés au client : 795 € dus → 818,85 € encaissés. Ces 23,85 €
-- ne sont pas du chiffre d'affaires d'activité, ils ne doivent donc
-- jamais être ajoutés au prix d'une réservation (ce qui fausserait le CA
-- et la marge). Ils vivent dans leur propre colonne et sortent en ligne
-- séparée du résumé des paiements.
--
-- 0 = pas de frais (espèces, ou RDV enregistré avant cette colonne) :
-- les dossiers existants restent valides tels quels.
alter table public.clients
  add column if not exists solde_frais_cb numeric not null default 0;

comment on column public.clients.solde_frais_cb is
  'Frais de carte bancaire (3 %) encaissés en plus du solde lors d''un RDV paiement réglé au terminal. Hors CA activités.';
