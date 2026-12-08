-- 0222 — Une image dans une réponse de FAQ.
--
-- « À quoi ressemble le mini-bus ? » se répond mieux avec une photo
-- qu'avec trois lignes de texte. Même logique que detail (0220) : la
-- réponse reste courte, l'image se voit une fois la question ouverte.

alter table public.catalogue_faq
  add column if not exists image_path text not null default '';

comment on column public.catalogue_faq.image_path is
  'Fichier du bucket catalogue-photos affiché sous la réponse. Vide = pas d''image.';

update public.catalogue_faq
   set image_path = 'van-mini-bus.jpg'
 where question = 'À quoi ressemble le mini-bus ?';
