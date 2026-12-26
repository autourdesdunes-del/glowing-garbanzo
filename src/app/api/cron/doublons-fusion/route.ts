import { createAdminClient } from "@/lib/supabase/admin";
import { fusionnerDoublonsSurs } from "@/lib/fusionDoublonsServeur";

// Passe quotidienne de rapprochement : les doublons du groupe sûr
// fusionnent tout seuls (demande de Mélanie, 2026-12-26 — "rends les
// bonnes pratiques automatiques plutôt que de former la conseillère").
//
// Le webhook fusionne déjà au fil de l'eau la carte qu'il vient de
// toucher ; ce cron attrape le reste : un dossier confirmé créé APRÈS la
// carte prospect, un numéro complété plus tard, un pseudo ajouté à la
// main. Les cas douteux ne sont jamais touchés — ils restent dans le
// bandeau "Doublon possible", à trancher par une conseillère.

export async function GET(request: Request) {
  const auth = request.headers.get("authorization");
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return new Response("Unauthorized", { status: 401 });
  }
  const resultat = await fusionnerDoublonsSurs(createAdminClient());
  return Response.json({
    fusionnees: resultat.fusionnees.length,
    erreurs: resultat.erreurs.length,
    detail: resultat.fusionnees,
    echecs: resultat.erreurs,
  });
}
