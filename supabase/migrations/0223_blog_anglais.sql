-- Version anglaise des articles de blog.
--
-- Le site a maintenant une version /en : les six articles publiés
-- s'affichaient encore en français. Un titre, un extrait et un corps
-- HTML en anglais par article ; vide = on retombe sur le français,
-- comme partout ailleurs dans la traduction du site.
alter table public.blog_articles
  add column if not exists titre_en text,
  add column if not exists extrait_en text,
  add column if not exists contenu_html_en text;

comment on column public.blog_articles.titre_en is
  'Titre en anglais ; vide = affiche le titre français.';
comment on column public.blog_articles.extrait_en is
  'Extrait en anglais ; vide = affiche l''extrait français.';
comment on column public.blog_articles.contenu_html_en is
  'Corps HTML en anglais ; vide = affiche le corps français.';
