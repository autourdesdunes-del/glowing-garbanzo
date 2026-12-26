-- Canal « À préciser » : ne plus mentir par défaut.
--
-- La colonne valait 'WhatsApp' par défaut, donc toute fiche créée sans
-- canal explicite — en particulier celles que le webhook Kommo crée au
-- premier message — s'affichait "WhatsApp" sans que personne ne l'ait
-- constaté. Jusqu'ici le vrai canal venait de la file Kommo
-- /leads/unsorted ; cette file est vide depuis que l'étape "Incoming
-- leads" est désactivée (2026-12-26), et les contacts Kommo ne portent
-- ni téléphone ni username exploitable pour une bonne moitié des leads.
-- Mieux vaut l'écrire : "À préciser" se voit sur la carte et appelle une
-- correction, "WhatsApp" à tort ne se voit jamais.

alter table clients drop constraint if exists clients_canal_check;
alter table clients add constraint clients_canal_check
  check (canal in ('Instagram','WhatsApp','TikTok','Email','Autre','À préciser'));

alter table clients alter column canal set default 'À préciser';

notify pgrst, 'reload schema';
