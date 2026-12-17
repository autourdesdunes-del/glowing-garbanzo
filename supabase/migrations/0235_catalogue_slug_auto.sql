-- Génération automatique de slug pour catalogue_activites (demande de
-- Mélanie, 2026-12-18) : une activité créée depuis le CRM (bouton "+" du
-- Catalogue, voir addCatalogueItem() dans AppShell.tsx) n'insère que
-- `ordre` — le slug restait null indéfiniment, jusqu'à ce qu'une employée
-- pense à le saisir à la main. Deux fiches récentes ("Assouan en avion",
-- "Certification plongée PADI Open Water") étaient dans ce cas, déjà
-- valide=true et donc visibles au catalogue public avec un lien mort
-- (/activites/<slug> 404 — lienActivite() replie sur /activite/<id>, qui
-- 404 aussi tant que slug reste null, voir activite/[id]/page.tsx).
--
-- Fait ici plutôt que côté app pour couvrir TOUS les chemins d'insertion
-- (CRM, scripts, futures migrations) sans dépendre de ce que chaque appelant
-- pense à remplir — et pour garantir l'unicité au même endroit que la
-- contrainte elle-même (catalogue_activites_slug_key, migration 0175).

create extension if not exists unaccent;

-- Même convention que les 91 fiches historiques (backfill initial, jamais
-- committé en migration) : minuscules, accents retirés, tout ce qui n'est
-- pas alphanumérique devient un tiret, tirets consécutifs fusionnés, bords
-- nettoyés. Vérifié sur plusieurs slugs existants (ex. "Le Caire en
-- mini-bus ViP (avec Grand Egyptian Museum)" → même résultat exact que
-- "le-caire-en-mini-bus-vip-avec-grand-egyptian-museum").
create or replace function catalogue_activites_slugify(texte text)
returns text
language sql
immutable
set search_path = public, extensions
as $$
  select trim(both '-' from
    regexp_replace(
      regexp_replace(lower(unaccent(coalesce(texte, ''))), '[^a-z0-9]+', '-', 'g'),
      '-{2,}', '-', 'g'
    )
  );
$$;

-- Ne régénère jamais le slug d'une fiche qui en a déjà un (modifier le nom
-- plus tard ne casse pas son URL) — ne s'applique qu'à un slug vide/null,
-- ou à un slug qui entrerait en collision avec une autre fiche (y compris
-- un slug saisi à la main, ou copié tel quel par duplicateCatalogueItem()
-- qui recopie aujourd'hui `...rest` sans y toucher).
create or replace function catalogue_activites_set_slug()
returns trigger
language plpgsql
as $$
declare
  base text;
  candidate text;
  n int := 1;
begin
  if new.slug is null or trim(new.slug) = '' then
    base := catalogue_activites_slugify(new.nom);
    if base = '' then
      return new; -- nom encore vide ou sans aucun caractère alphanumérique
    end if;
  else
    base := new.slug;
  end if;

  candidate := base;
  while exists (
    select 1 from catalogue_activites
    where slug = candidate and id is distinct from new.id
  ) loop
    n := n + 1;
    candidate := base || '-' || n;
  end loop;

  new.slug := candidate;
  return new;
end;
$$;

drop trigger if exists trg_catalogue_activites_set_slug on catalogue_activites;
create trigger trg_catalogue_activites_set_slug
  before insert or update of nom, slug on catalogue_activites
  for each row execute function catalogue_activites_set_slug();

-- Backfill immédiat des fiches déjà en base avec un slug vide (touche nom
-- sans le changer, uniquement pour déclencher le trigger ci-dessus).
update catalogue_activites set nom = nom where slug is null or trim(slug) = '';

-- Garde-fou au niveau base : une fiche sans slug ne doit jamais devenir
-- "valide" (donc jamais visible au catalogue public) — qu'elle qu'en soit
-- la raison (nom encore vide, bug futur du trigger, etc.). Couvre toutes
-- les requêtes publiques (`.eq("valide", true)`, une dizaine de sites
-- d'appel côté vitrine) sans avoir à les modifier une par une.
alter table catalogue_activites
  add constraint catalogue_activites_valide_requiert_slug
  check ((not valide) or (slug is not null and trim(slug) <> ''));
