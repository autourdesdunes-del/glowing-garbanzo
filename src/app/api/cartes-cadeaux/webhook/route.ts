import { randomBytes } from "crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { CarteCadeau } from "@/lib/types";
import { sendBuyerConfirmationEmail, sendRecipientGiftEmail, sendAgencyNotificationEmail } from "@/lib/cartesCadeaux/send";

// Reçoit une notification à chaque carte cadeau vendue sur le site vitrine
// (carte-cadeau/, paiement PayPal réel capturé côté WordPress). Appelé par
// le script de la page juste après que onApprove ait confirmé la capture
// PayPal — voir showConfirmation() dans gc2_script.html. Protégé par un
// jeton partagé dans l'URL, même principe que le webhook Kommo.
//
// Déclenche aussi les deux e-mails (acheteur tout de suite ; bénéficiaire
// tout de suite si "envoyer maintenant" a été choisi, sinon le cron
// /api/cron/cartes-cadeaux-envoi s'en charge à la date demandée) — demande
// de Mélanie, 2026-12-09.
//
// CORS : cet appel part du navigateur du client (fetch() depuis la page
// WordPress), pas d'un serveur à serveur — bug bloquant trouve le
// 2026-12-18 (un vrai paiement PayPal capture, mais aucune carte creee,
// aucun e-mail envoye). Sans en-tetes CORS, le navigateur bloque
// silencieusement l'appel au preflight OPTIONS (echec jamais visible car
// sendCarteCadeauWebhook() avale l'erreur avec un .catch(()=>{}) vide cote
// page). Ajouter ici toute origine qui appelle ce webhook depuis un
// navigateur (le site vitrine, le jour ou il vendra la carte lui aussi).
const ALLOWED_ORIGINS = new Set(["https://www.autourdesduneshurghada.com", "https://autourdesduneshurghada.com"]);

function corsHeaders(origin: string | null): HeadersInit {
  if (!origin || !ALLOWED_ORIGINS.has(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };
}

export async function OPTIONS(request: Request) {
  const origin = request.headers.get("origin");
  return new Response(null, { status: 204, headers: corsHeaders(origin) });
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const cors = corsHeaders(origin);
  const url = new URL(request.url);
  const token = url.searchParams.get("token");
  const expected = process.env.CARTES_CADEAUX_WEBHOOK_SECRET;

  if (!expected || token !== expected) {
    return new Response("Unauthorized", { status: 401, headers: cors });
  }

  let payload: Record<string, unknown> = {};
  try {
    payload = await request.json();
  } catch {
    return new Response("Bad request", { status: 400, headers: cors });
  }

  const code = String(payload.code || "").trim();
  const orderId = String(payload.orderId || "").trim();
  const montant = Number(payload.montant) || 0;
  if (!code || !orderId || !montant) {
    return new Response("Missing fields", { status: 400, headers: cors });
  }

  // "moi_meme" (nouveau, demande de Melanie le 2026-12-17 pour Noel) : le
  // beneficiaire ne recoit jamais d'e-mail automatique, l'acheteur garde la
  // main (carte/PDF dans son propre e-mail). "programmee" : comportement
  // existant, avec une date obligatoire (peut etre aujourd'hui, auquel cas
  // on envoie tout de suite comme avant).
  const envoiMode = payload.envoiMode === "moi_meme" ? "moi_meme" : "programmee";
  const dateEnvoiRaw = payload.dateEnvoi ? String(payload.dateEnvoi) : "";
  const today = new Date().toLocaleDateString("en-CA");
  const envoiImmediat = envoiMode === "programmee" && (!dateEnvoiRaw || dateEnvoiRaw <= today);

  const admin = createAdminClient();
  const { data: carte, error } = await admin
    .from("cartes_cadeaux")
    .upsert(
      {
        code,
        paypal_order_id: orderId,
        montant_initial: montant,
        montant_restant: montant,
        destinataire_nom: String(payload.destinataireNom || ""),
        acheteur_nom: String(payload.acheteurNom || ""),
        acheteur_email: String(payload.acheteurEmail || ""),
        acheteur_telephone: String(payload.acheteurTelephone || ""),
        theme: String(payload.theme || ""),
        message_personnel: String(payload.messagePersonnel || ""),
        date_expiration: payload.dateExpiration ? String(payload.dateExpiration) : null,
        destinataire_email: String(payload.destinataireEmail || ""),
        date_envoi: envoiMode === "moi_meme" ? null : envoiImmediat ? null : dateEnvoiRaw || today,
        envoi_statut: envoiMode === "moi_meme" ? "en_attente" : envoiImmediat ? "envoye" : "en_attente",
        envoi_mode: envoiMode,
        envoye_at: envoiImmediat ? new Date().toISOString() : null,
        send_token: randomBytes(16).toString("hex"),
        acheteur_email_envoye_at: new Date().toISOString(),
      },
      { onConflict: "code" }
    )
    .select()
    .single();

  if (error || !carte) {
    return new Response(error?.message || "Erreur", { status: 500, headers: cors });
  }

  const carteCadeau = carte as CarteCadeau;
  await sendBuyerConfirmationEmail(carteCadeau, envoiImmediat);
  if (envoiImmediat) {
    await sendRecipientGiftEmail(carteCadeau);
  }
  // Notification interne — l'agence n'etait prevenue de rien avant, demande
  // de Mélanie, 2026-12-18. Au meilleur effort : une erreur ici ne doit pas
  // faire echouer l'achat ni les e-mails deja envoyes au client.
  await sendAgencyNotificationEmail(carteCadeau);

  return new Response("ok", { status: 200, headers: cors });
}
