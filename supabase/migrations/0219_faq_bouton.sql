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

-- Explication repliée sous le « Petit conseil » de la carte À prévoir :
-- le conseil dit quoi faire, ce détail dit ce que c'est et comment le
-- demander. Replié par défaut, pour ne pas alourdir la carte.
alter table public.catalogue_activites
  add column if not exists conseil_detail text not null default '';

comment on column public.catalogue_activites.conseil_detail is
  'Explication dépliable sous le « Petit conseil » de la fiche publique. Vide = pas de lien à cliquer.';

update public.catalogue_activites
   set conseil_detail =
'Une breakfast box, c''est le petit-déjeuner de l''hôtel emballé à emporter : viennoiseries, fruits, boisson. Un dîner tardif, c''est un repas mis de côté et réchauffé à votre retour, après la fermeture du buffet.

Les deux sont compris dans votre pension, vous ne payez rien de plus. Demandez-les à la réception la veille au soir, en donnant votre numéro de chambre, l''heure de départ et l''heure de retour. Si on vous répond que ce n''est pas possible, écrivez-nous : nous appelons l''hôtel pour vous.'
 where slug = 'louxor-en-mini-bus';
