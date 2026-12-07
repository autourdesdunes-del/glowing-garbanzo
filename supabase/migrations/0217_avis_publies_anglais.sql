-- Traduction anglaise des avis affichés sur la vitrine — demande de
-- Mélanie du 2026-12-07, dans la foulée du passage du site en anglais :
-- « tu devrais peut-être du coup traduire les avis ? ».
--
-- Les avis sont écrits en français par des voyageurs français. Un
-- visiteur anglophone ne peut pas les lire, et c'est précisément la
-- preuve dont il a le plus besoin avant de réserver depuis l'étranger.
--
-- Le texte d'origine n'est JAMAIS écrasé : la traduction vit à côté,
-- et la vitrine indique clairement « Translated from French » quand
-- elle l'affiche. Un avis traduit sans le dire n'est plus un
-- témoignage, c'est une citation réécrite.
--
-- Colonnes nulles par défaut : tant qu'une traduction manque, la
-- vitrine anglaise retombe sur le texte français plutôt que de perdre
-- l'avis.
alter table avis_publies add column if not exists texte_en text;
alter table avis_publies add column if not exists activite_en text;

notify pgrst, 'reload schema';
