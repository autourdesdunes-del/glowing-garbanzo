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
  const page = (from: number, avecTotal: boolean) =>
    supabase
      .from(table)
      .select(select, avecTotal ? { count: "exact" } : undefined)
      .order(orderColumn, { ascending })
      .order("id", { ascending: true })
      .range(from, from + TAILLE_PAGE - 1);

  const premiere = await page(0, true);
  if (premiere.error) throw premiere.error;
  const debut = (premiere.data ?? []) as T[];
  const total = premiere.count ?? debut.length;
  if (debut.length === 0 || total <= TAILLE_PAGE) return { data: debut, error: null };

  const departs: number[] = [];
  for (let from = TAILLE_PAGE; from < total; from += TAILLE_PAGE) departs.push(from);
  const suites = await Promise.all(departs.map((from) => page(from, false)));

  const all = [...debut];
  for (const s of suites) {
    if (s.error) throw s.error;
    all.push(...((s.data ?? []) as T[]));
  }
  return { data: all, error: null };
}
