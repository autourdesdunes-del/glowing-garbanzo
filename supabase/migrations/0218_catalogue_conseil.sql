-- 0218 — « Petit conseil » par activité sur la fiche publique.
--
-- La maquette du site vitrine (2026-12-07) termine le bloc « À prévoir »
-- par un conseil pratique propre à l'activité : pour Louxor, demander à
-- l'hôtel une breakfast box et un dîner tardif, puisqu'on part avant le
-- petit-déjeuner et qu'on rentre après le service du soir. Ce n'est ni
-- une inclusion ni un objet à emporter : d'où une colonne à part.
--
-- Vide par défaut : la fiche n'affiche la ligne que si elle est remplie.

alter table public.catalogue_activites
  add column if not exists conseil text not null default '';

comment on column public.catalogue_activites.conseil is
  'Conseil pratique affiché sous « À prévoir » sur la fiche publique. Vide = pas de ligne.';

update public.catalogue_activites
   set conseil = 'demandez à votre hôtel une breakfast box et un dîner tardif. '
                 'Vous partez avant le petit-déjeuner et vous rentrez après le '
                 'service du soir.'
 where slug = 'louxor-en-mini-bus';
