-- Avis affichés sur la vitrine — demande de Mélanie du 2026-12-07 : « est-ce
-- que les avis il peut y en avoir plus et qu'ils soient reliés aux vrais avis
-- Google et TripAdvisor ? uniquement les 30 plus récents qui tournent et
-- uniquement des 5 étoiles des 30 plus récents ».
--
-- Jusqu'ici les trois avis de l'accueil étaient écrits en dur dans
-- page.tsx (repris de l'article de blog Mahmya). Cette table les sort du
-- code pour qu'ils puissent venir des vraies sources.
--
-- Limite à connaître avant de brancher quoi que ce soit : aucune API
-- publique ne rend 30 avis. Google Places (New) en renvoie 5 au maximum
-- par établissement, sans pagination ; l'API Content de TripAdvisor
-- aussi. Seule l'API Google Business Profile, réservée au propriétaire
-- de la fiche, rend l'historique complet — elle demande un projet Google
-- Cloud, une demande d'accès validée par Google, et le consentement
-- OAuth du compte qui gère la fiche. La table est donc conçue pour être
-- alimentée par n'importe laquelle de ces sources, ou à la main.
--
-- `source_id` : identifiant de l'avis chez la source, pour qu'une
-- synchronisation répétée ne crée pas de doublons. Nul pour un avis
-- saisi à la main.
-- `masque` : retirer un avis de la vitrine sans le supprimer (on garde
-- la trace, et une resynchronisation ne le fera pas réapparaître).
create table if not exists avis_publies (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source in ('Google', 'TripAdvisor', 'Manuel')),
  source_id text,
  auteur text not null,
  note smallint not null check (note between 1 and 5),
  texte text not null,
  activite text not null default '',
  publie_le date not null,
  lien text not null default '',
  masque boolean not null default false,
  created_at timestamptz not null default now()
);

-- Un même avis ne rentre qu'une fois par source. Index partiel : les avis
-- saisis à la main (source_id nul) ne sont pas concernés.
create unique index if not exists avis_publies_source_unique
  on avis_publies (source, source_id)
  where source_id is not null;

-- Tri par date : la vitrine ne lit que les 30 plus récents.
create index if not exists avis_publies_recents
  on avis_publies (publie_le desc)
  where masque = false;

alter table avis_publies enable row level security;

-- Lecture publique, comme le catalogue : même donnée pour une visiteuse
-- anonyme et pour une cliente connectée (voir 0210).
create policy "public read avis_publies" on avis_publies
  for select to anon using (masque = false);
create policy "public read avis_publies authenticated" on avis_publies
  for select to authenticated using (masque = false);

-- Écriture réservée à l'équipe (chantier 0207).
create policy "equipe write avis_publies" on avis_publies
  for all to authenticated using (est_equipe()) with check (est_equipe());

notify pgrst, 'reload schema';
