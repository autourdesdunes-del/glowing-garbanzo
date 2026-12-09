-- Ajoute l'envoi automatique des deux e-mails de carte cadeau (acheteur +
-- beneficiaire) : il faut desormais un e-mail beneficiaire et une date
-- d'envoi (immediat ou programme), un jeton pour les liens "Envoyer
-- maintenant" / "Changer la date" dans l'e-mail acheteur (pas de login),
-- et un suivi d'etat pour que le cron ne renvoie jamais deux fois le
-- meme e-mail beneficiaire (demande de Melanie, 2026-12-09).
alter table cartes_cadeaux
  add column if not exists destinataire_email text not null default '',
  add column if not exists date_envoi date,
  add column if not exists envoi_statut text not null default 'en_attente'
    check (envoi_statut in ('en_attente', 'envoye')),
  add column if not exists envoye_at timestamptz,
  add column if not exists send_token text,
  add column if not exists acheteur_email_envoye_at timestamptz,
  add column if not exists paiement_mode text not null default 'PayPal';

update cartes_cadeaux set send_token = encode(gen_random_bytes(16), 'hex') where send_token is null;

alter table cartes_cadeaux alter column send_token set not null;

create unique index if not exists cartes_cadeaux_send_token_key on cartes_cadeaux (send_token);
create index if not exists cartes_cadeaux_envoi_statut_date_envoi_idx
  on cartes_cadeaux (envoi_statut, date_envoi);

notify pgrst, 'reload schema';
