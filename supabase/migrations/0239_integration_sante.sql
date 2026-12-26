-- Santé des intégrations : une ligne par vérification, écrasée à chaque
-- passage. Sert au bandeau rouge du tableau de bord.
--
-- Pourquoi : le jeton d'API Kommo a expiré et personne ne l'a su pendant
-- trois mois. Tout échouait en silence — kommoFetch renvoyait null sur un
-- 401 exactement comme sur "rien trouvé", le cron de rattrapage passait
-- au lead suivant, et le healthcheck existant ne surveillait que l'arrivée
-- des messages (qui, elle, fonctionnait). Désormais chaque panne écrit ici
-- et se voit dans le CRM.

create table if not exists integration_sante (
  cle text primary key,
  ok boolean not null,
  detail text not null default '',
  -- Depuis quand c'est en panne : posé au premier échec, effacé au
  -- premier succès. C'est ce qui permet d'écrire "depuis 3 mois" dans
  -- le bandeau plutôt qu'un simple "en panne".
  en_panne_depuis timestamptz,
  verifie_le timestamptz not null default now()
);

alter table integration_sante enable row level security;

-- Lecture pour toute l'équipe connectée (le bandeau). L'écriture passe
-- par la clé de service (crons et routes serveur), jamais le navigateur.
create policy "team read integration sante" on integration_sante
  for select to authenticated using (true);

notify pgrst, 'reload schema';
