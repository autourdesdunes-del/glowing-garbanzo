-- (c) Journal des événements d'authentification, et (b) un auteur
--     identifiable pour les scripts.
--
-- Contexte : le 27/12/2026, impossible d'expliquer trois déconnexions
-- d'Audray. auth.audit_log_entries est vide sur ce projet (Supabase ne le
-- conserve pas) et les sessions fermées disparaissent de auth.sessions.
-- On garde donc notre propre trace.

-- ── (c) ───────────────────────────────────────────────────────────────
create table if not exists auth_evenements (
  id uuid primary key default gen_random_uuid(),
  -- Rempli quand on le connaît ; une déconnexion subie arrive souvent
  -- alors que la session est déjà perdue, d'où les colonnes nullables.
  user_id uuid,
  email text not null default '',
  -- connexion | deconnexion | jeton_rafraichi | jeton_echec | session_reprise
  evenement text not null,
  detail text not null default '',
  -- Pour distinguer un onglet du navigateur d'Audray de celui de sa
  -- Yasmine, et un téléphone d'un ordinateur.
  user_agent text not null default '',
  -- Plusieurs onglets sur le même compte : cet identifiant, tiré au sort
  -- par onglet, permet de voir lequel a décroché.
  onglet text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists auth_evenements_created_idx on auth_evenements (created_at desc);
create index if not exists auth_evenements_email_idx on auth_evenements (email, created_at desc);

alter table auth_evenements enable row level security;

-- Lecture réservée aux membres connectés. L'écriture est ouverte à la clé
-- anonyme : une déconnexion subie se produit précisément quand la session
-- vient d'être perdue — exiger d'être connecté pour la journaliser
-- reviendrait à ne jamais journaliser le cas qui nous intéresse. La table
-- est en ajout seul et ne contient aucune donnée client.
create policy "equipe lit le journal auth" on auth_evenements
  for select to authenticated using (true);
create policy "journalisation libre" on auth_evenements
  for insert to anon, authenticated with check (true);

-- ── (b) ───────────────────────────────────────────────────────────────
-- Les scripts de maintenance écrivent avec la clé de service : auth.uid()
-- est nul, donc actor_email restait vide et leurs 1 062 lignes du
-- 26/12 se sont fondues dans le journal de l'équipe, au point d'en
-- chasser les 162 actions d'Audray (plafond de 1 000 lignes de la vue).
-- Ils envoient désormais un en-tête X-CRM-Acteur, que le trigger lit en
-- repli. Pas de risque d'usurpation : ce repli ne sert que lorsque
-- auth.uid() est nul, c'est-à-dire hors session — et la RLS interdit
-- alors toute écriture sur les tables métier.
create or replace function log_activity_acteur() returns text as $$
declare
  courriel text;
  entete text;
begin
  select email into courriel from auth.users where id = auth.uid();
  if courriel is not null then
    return courriel;
  end if;
  begin
    entete := current_setting('request.headers', true)::json ->> 'x-crm-acteur';
  exception when others then
    entete := null;
  end;
  return entete;
end;
$$ language plpgsql stable security definer;

comment on function log_activity_acteur is
  'Auteur à inscrire dans activity_log : l''email de la session, sinon l''en-tête X-CRM-Acteur envoyé par les scripts de maintenance.';

-- On ne réécrit PAS log_activity() à la main : elle fait 190 lignes et a
-- été modifiée plusieurs fois (0121, 0142, 0143). On repart de la
-- définition réellement en place et on n'y remplace que la ligne qui
-- détermine l'auteur — tout le reste est reconduit à l'identique.
do $$
declare
  def text;
  patch text;
begin
  select pg_get_functiondef(p.oid) into def
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where p.proname = 'log_activity' and n.nspname = 'public';

  if def is null then
    raise exception 'log_activity() introuvable';
  end if;

  patch := replace(
    def,
    'select email into actor from auth.users where id = auth.uid();',
    'actor := log_activity_acteur();'
  );

  if patch = def then
    raise exception 'la ligne qui détermine l''auteur n''a pas été trouvée dans log_activity() — ne rien changer';
  end if;

  execute patch;
end $$;

notify pgrst, 'reload schema';
