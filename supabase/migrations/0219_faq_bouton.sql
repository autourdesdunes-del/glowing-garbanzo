-- 0219 — Un bouton d'action sous une réponse de FAQ.
--
-- Certaines questions appellent une suite plutôt qu'une explication :
-- « peut-on ajouter une visite hors programme ? » se termine par « prenez
-- la formule en voiture privée ». Un lien dans le texte se perd, un
-- bouton transforme la question en vente.
--
-- Les deux colonnes sont vides par défaut : sans elles, la réponse
-- s'affiche comme avant.

alter table public.catalogue_faq
  add column if not exists lien_href text not null default '',
  add column if not exists lien_libelle text not null default '';

comment on column public.catalogue_faq.lien_href is
  'Chemin interne (ex. /activites/louxor-en-voiture-privee) du bouton affiché sous la réponse. Vide = pas de bouton.';
comment on column public.catalogue_faq.lien_libelle is
  'Texte du bouton. Vide = pas de bouton, même si lien_href est rempli.';

update public.catalogue_faq
   set lien_href = '/activites/louxor-en-voiture-privee',
       lien_libelle = 'Voir Louxor en voiture privée'
 where question = 'Peut-on ajouter une visite qui n''est pas au programme ?';
