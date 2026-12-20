-- Frais PayPal pris en charge par l'agence.
--
-- Quand une cliente paie sans cocher « entre proches », PayPal prélève des
-- frais : 45 € envoyés, 43,34 € reçus. Le séjour restait alors débiteur de
-- 1,66 €, affichés partout comme « 1,66 € to pay to activity » — un
-- montant que personne ne réclame jamais sur place.
--
-- L'agence peut désormais déclarer qu'elle prend ces frais à sa charge.
-- Deux écritures, volontairement distinctes :
--   * `frais_offerts` sur le paiement : la trace de ce que ce geste coûte
--     à l'agence, pour pouvoir le totaliser par mois ;
--   * une ligne dans `paiements_etapes` (mode « Frais PayPal offerts »),
--     pour que tous les calculs de reste à payer — fiche client, badges
--     d'activité, bloc équipe Égypte, documents — en tiennent compte sans
--     qu'il faille les reprendre un par un. Elle pointe vers le paiement
--     d'origine pour pouvoir annuler le geste proprement.
--
-- Aucun prix d'activité ni tarif catalogue n'est touché : le chiffre
-- d'affaires des activités reste identique.
alter table public.paypal_paiements
  add column if not exists frais_offerts numeric not null default 0;

alter table public.paiements_etapes
  add column if not exists paypal_paiement_id uuid
    references public.paypal_paiements(id) on delete set null;

comment on column public.paypal_paiements.frais_offerts is
  'Frais PayPal pris en charge par l''agence sur ce paiement (0 = à la charge du client).';
comment on column public.paiements_etapes.paypal_paiement_id is
  'Paiement PayPal à l''origine de cette ligne (frais offerts), pour pouvoir annuler le geste.';
