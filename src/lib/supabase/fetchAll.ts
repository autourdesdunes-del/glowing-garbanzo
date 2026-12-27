import type { SupabaseClient } from "@supabase/supabase-js";

// PostgREST plafonne chaque requête à un maximum de lignes (1000 sur ce
// projet) même sans .limit() explicite dans le code — un simple
// .select("*") silencieux perd les lignes au-delà de ce seuil, sans erreur
// ni avertissement. Découvert le 13/09 : la table `clients` avait dépassé
// 1000 lignes, et les 71 clients les plus anciens (donc, pour les
// prospects, les plus urgents à relancer selon urgenceProspect) avaient
// disparu de tout le CRM — tableau de bord, Kanban, listes — sans que rien
// ne le signale. Ce helper boucle par pages de 1000 jusqu'à épuisement au
// lieu de faire confiance à une seule requête.
//
// Les pages partent maintenant EN PARALLÈLE au lieu de s'enchaîner. La
// première requête ramène à la fois la page 1 et le total exact, ce qui
// permet de demander toutes les suivantes d'un coup. Mesuré le 2026-12-27
// sur `clients` (2 504 lignes, ~750 Ko compressés par page) : trois
// allers-retours de 0,6 à 1,4 s chacun, soit 3 à 4 secondes d'écran figé
// avant le premier affichage — et autant sur `reservations`. C'est le gros
// du "le CRM rame" signalé ce jour-là.
const TAILLE_PAGE = 1000;

export async function fetchAllRows<T>(
  supabase: SupabaseClient,
  table: string,
  select: string,
  orderColumn: string,
  ascending: boolean
): Promise<{ data: T[]; error: null }> {
  // Le tri secondaire sur `id` rend la pagination déterministe : deux
  // lignes au même created_at pouvaient sinon changer d'ordre d'une page
  // à l'autre, et donc être lues deux fois ou pas du tout. Invisible tant
  // que les pages s'enchaînaient lentement, bien réel dès qu'elles
  // partent ensemble.
  //
  // Mais toutes les tables n'ont pas de colonne `id` : reservation_couts
  // est clé primaire sur reservation_id. La requête partait alors en 400
  // ("column reservation_couts.id does not exist") et bloquait tout le
  // chargement du CRM (constaté le 2026-12-27). On tente donc le tri
  // secondaire, et on s'en passe quand la table ne s'y prête pas.
  let avecTieBreak = true;
  const page = (from: number, avecTotal: boolean) => {
    const q = supabase
      .from(table)
      .select(select, avecTotal ? { count: "exact" } : undefined)
      .order(orderColumn, { ascending });
    return (avecTieBreak ? q.order("id", { ascending: true }) : q).range(
      from,
      from + TAILLE_PAGE - 1
    );
  };

  let premiere = await page(0, true);
  // 42703 = colonne inexistante : c'est le tri secondaire, pas la requête.
  if (premiere.error && (premiere.error as { code?: string }).code === "42703") {
    avecTieBreak = false;
    premiere = await page(0, true);
  }
  if (premiere.error) throw premiere.error;
  const all = [...((premiere.data ?? []) as T[])];
  // Page incomplète : il n'y a rien après, quel que soit le total annoncé.
  if (all.length < TAILLE_PAGE) return { data: all, error: null };

  // Le total annoncé par `count: "exact"` n'est pas fiable ici. Mesuré le
  // 2026-12-27 : avec la clé du navigateur il revient à **0** alors que la
  // page contient bien 1 000 lignes (il se lit dans l'en-tête
  // content-range, filtré par la RLS et pas toujours exposé au
  // navigateur). La version déployée ce jour-là s'est donc arrêtée à
  // 1 000 clients sur 2 504 et le CRM ne finissait plus de charger.
  //
  // Règle : on ne croit le total que s'il est strictement supérieur à ce
  // qu'on a déjà lu. Sinon on reprend l'enchaînement page par page
  // jusqu'à une page incomplète — le comportement d'origine, lent mais
  // incapable de perdre des lignes.
  const annonce = premiere.count;
  const total = typeof annonce === "number" && annonce > all.length ? annonce : null;

  if (total === null) {
    for (let from = TAILLE_PAGE; ; from += TAILLE_PAGE) {
      const suite = await page(from, false);
      if (suite.error) throw suite.error;
      const lot = (suite.data ?? []) as T[];
      all.push(...lot);
      if (lot.length < TAILLE_PAGE) break;
    }
    return { data: all, error: null };
  }

  const departs: number[] = [];
  for (let from = TAILLE_PAGE; from < total; from += TAILLE_PAGE) departs.push(from);
  const suites = await Promise.all(departs.map((from) => page(from, false)));
  for (const s of suites) {
    if (s.error) throw s.error;
    all.push(...((s.data ?? []) as T[]));
  }
  return { data: all, error: null };
}
