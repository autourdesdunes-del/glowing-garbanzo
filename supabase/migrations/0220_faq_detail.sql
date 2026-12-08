-- 0220 — Explication repliée à l'intérieur d'une réponse de FAQ.
--
-- Même besoin que conseil_detail sur la carte À prévoir (0219) : la
-- réponse dit quoi faire, le détail dit ce que c'est. La question « on
-- part avant le petit-déjeuner, comment on mange ? » renvoie à la
-- breakfast box — encore faut-il savoir ce que c'est et comment la
-- demander, sans alourdir la réponse pour celles qui le savent déjà.

alter table public.catalogue_faq
  add column if not exists detail text not null default '';

comment on column public.catalogue_faq.detail is
  'Explication dépliable sous la réponse, derrière un lien à cliquer. Vide = pas de lien.';

update public.catalogue_faq
   set detail =
'Une breakfast box, c''est le petit-déjeuner de l''hôtel emballé à emporter : viennoiseries, fruits, boisson. Un dîner tardif, c''est un repas mis de côté et réchauffé à votre retour, après la fermeture du buffet.

Les deux sont compris dans votre pension, vous ne payez rien de plus. Demandez-les à la réception la veille au soir, en donnant votre numéro de chambre, l''heure de départ et l''heure de retour. Si on vous répond que ce n''est pas possible, écrivez-nous : nous appelons l''hôtel pour vous.'
 where question = 'On part avant le petit-déjeuner et on rentre après le dîner. Comment on mange ?';
