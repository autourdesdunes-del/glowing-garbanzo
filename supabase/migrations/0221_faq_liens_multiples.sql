-- 0221 — Plusieurs boutons sous une réponse de FAQ.
--
-- 0219 n'en permettait qu'un. La question « 4 h 30 de route avec des
-- enfants ? » appelle deux sorties : la voiture privée et l'avion. Un
-- tableau JSON plutôt qu'une deuxième paire de colonnes, pour ne pas
-- recommencer à la troisième.
--
-- lien_href / lien_libelle restent lus en repli : les réponses à un
-- seul bouton n'ont pas à être réécrites.

alter table public.catalogue_faq
  add column if not exists liens jsonb not null default '[]'::jsonb;

comment on column public.catalogue_faq.liens is
  'Boutons sous la réponse : [{"href": "/activites/...", "libelle": "..."}]. Vide = on lit lien_href/lien_libelle.';
