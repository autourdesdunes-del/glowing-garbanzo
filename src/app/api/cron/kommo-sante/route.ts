import { createAdminClient } from "@/lib/supabase/admin";
import { pingKommoApi } from "@/lib/kommoApi";
import {
  noterSante,
  SANTE_KOMMO_API,
  SANTE_KOMMO_WEBHOOK_ETAPES,
} from "@/lib/integrationSante";

// Vérifie activement ce qui, jusqu'ici, ne se voyait nulle part :
//
// 1. Le jeton d'API Kommo. Expiré depuis ~août 2026, il renvoyait 401 sur
//    chaque appel — kommoFetch répondait null, exactement comme "aucun
//    résultat". Conséquences invisibles : la recherche de lead de
//    "+ Nouveau client" restait vide (donc les dossiers confirmés se
//    créaient sans lien Kommo, d'où ~80 doublons), et le cron de
//    rattrapage ne corrigeait plus aucun statut.
// 2. Le webhook Kommo "changement d'étape", muet depuis le 2026-09-30.
//    L'ancien healthcheck ne surveillait que les MESSAGES (event_type
//    "prospect_message"), qui eux continuaient d'arriver : la panne de
//    l'autre webhook passait donc totalement sous le radar.
//
// Le cron ne corrige rien, il constate — le bandeau rouge du tableau de
// bord lit integration_sante (migration 0239).

// Le compte reçoit des changements d'étape tous les jours. 24 h de
// silence complet valent alerte (demande de Mélanie, 2026-12-26) :
// Kommo coupe un webhook de lui-même dès qu'il juge une réponse
// invalide — c'est ce qu'il a fait le 2026-09-30, sans que rien ne le
// dise pendant trois mois. On veut le voir le lendemain, pas le
// trimestre suivant.
const SILENCE_ETAPES_HEURES = 24;

export async function GET(request: Request) {
  const auth = request.headers.get("authorization");
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return new Response("Unauthorized", { status: 401 });
  }

  const admin = createAdminClient();

  const api = await pingKommoApi();
  await noterSante(
    admin,
    SANTE_KOMMO_API,
    api.ok,
    api.ok
      ? ""
      : api.status === 401
        ? "Jeton d'API expiré ou révoqué (401). La recherche de lead dans « + Nouveau client » reste vide et le rattrapage des statuts ne fait plus rien."
        : `L'API Kommo ne répond pas (${api.status || "injoignable"}).`
  );

  const { data: dernier } = await admin
    .from("kommo_webhook_events")
    .select("created_at")
    .in("event_type", ["lead_status_changed", "lead_added"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const le = dernier?.created_at ? new Date(dernier.created_at) : null;
  const heures = le ? (Date.now() - le.getTime()) / 3600000 : null;
  const webhookOk = heures !== null && heures < SILENCE_ETAPES_HEURES;
  await noterSante(
    admin,
    SANTE_KOMMO_WEBHOOK_ETAPES,
    webhookOk,
    webhookOk
      ? ""
      : `Aucun changement d'étape reçu depuis ${
          le ? le.toLocaleString("fr-FR") : "toujours"
        }. Kommo a probablement coupé le webhook ("Webhook disabled due to an invalid response") : Paramètres → Webhooks, puis réactiver.`
  );

  return Response.json({ api, webhookEtapes: { ok: webhookOk, dernier: dernier?.created_at ?? null } });
}
