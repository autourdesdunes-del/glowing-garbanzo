-- Luis gère maintenant deux quotas indépendants par jour (vérifications de
-- dossier ET relances prospects, demande de Mélanie, 2026-11-30 — Justine
-- en fait beaucoup moins que Sylvie) : luis_etat devient une ligne par
-- personne, par jour, PAR TYPE de quota plutôt qu'une seule ligne par
-- personne/jour. Les lignes déjà en base (toutes des vérifications de
-- dossier, seul quota qui existait jusqu'ici) sont explicitement marquées
-- "verif" pour ne rien casser côté historique déjà affiché (Stat employés).
alter table luis_etat add column if not exists type text not null default 'verif';

alter table luis_etat drop constraint if exists luis_etat_user_id_date_key;
alter table luis_etat add constraint luis_etat_user_id_date_type_key unique (user_id, date, type);

notify pgrst, 'reload schema';
