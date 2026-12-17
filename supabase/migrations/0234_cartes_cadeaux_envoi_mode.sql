-- Pour Noel, beaucoup de clients achetent la carte a l'avance mais veulent
-- l'offrir le 24 ou le 25 : jusqu'ici, le formulaire ne proposait qu'un
-- "tout de suite" (date_envoi vide = envoye immediatement) ou une date
-- precise, et le beneficiaire recevait toujours un e-mail automatique a
-- terme. Mélanie veut un vrai 3e cas : "je l'offre moi-meme", ou le
-- beneficiaire ne recoit jamais rien automatiquement (l'acheteur gere
-- l'envoi lui-meme, carte/PDF en main) — demande du 2026-12-17.
--
-- On ajoute une colonne explicite plutot que de deduire ce mode de
-- date_envoi IS NULL, pour ne pas confondre avec l'ancien sens de "vide"
-- (qui voulait dire "tout de suite", pas "jamais").
alter table cartes_cadeaux
  add column if not exists envoi_mode text not null default 'programmee'
    check (envoi_mode in ('moi_meme', 'programmee'));

notify pgrst, 'reload schema';
