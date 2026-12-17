import { createAdminClient } from "@/lib/supabase/admin";
import { CarteCadeau } from "@/lib/types";
import { sendRecipientGiftEmail } from "@/lib/cartesCadeaux/send";

// Lien "Envoyer maintenant" de l'e-mail acheteur — cliqué depuis la boîte
// mail, donc pas de session CRM : authentifié par le jeton send_token de
// la carte plutôt qu'un login (demande de Mélanie, 2026-12-09).
function page(title: string, message: string) {
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${title}</title>
<style>body{font-family:'DM Sans',Helvetica,Arial,sans-serif;background:#E9E4DC;color:#2E2620;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0}
.card{background:#F3E8D6;border-radius:24px;padding:40px 32px;max-width:420px;text-align:center;box-shadow:0 18px 40px rgba(62,46,34,0.12)}
h1{font-size:22px;margin:0 0 10px}p{font-size:15px;line-height:1.5;color:#5A4A3C;margin:0}</style></head>
<body><div class="card"><h1>${title}</h1><p>${message}</p></div></body></html>`;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code") || "";
  const token = url.searchParams.get("token") || "";
  if (!code || !token) {
    return new Response(page("Lien invalide", "Il manque des informations dans ce lien."), {
      status: 400,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  }

  const admin = createAdminClient();
  const { data: carte } = await admin.from("cartes_cadeaux").select("*").eq("code", code).eq("send_token", token).maybeSingle();

  if (!carte) {
    return new Response(page("Lien invalide", "Ce lien ne correspond à aucune carte cadeau."), {
      status: 404,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  }

  if (carte.envoi_statut === "envoye") {
    return new Response(page("Déjà envoyée", `La carte a déjà été envoyée à ${carte.destinataire_nom}.`), {
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  }

  if (carte.envoi_mode === "moi_meme") {
    return new Response(
      page("Rien à envoyer", "Cette carte est à offrir par vous-même : il n'y a pas d'envoi automatique à déclencher."),
      { headers: { "Content-Type": "text/html; charset=utf-8" } }
    );
  }

  const result = await sendRecipientGiftEmail(carte as CarteCadeau);
  if (!result.ok) {
    return new Response(page("Un problème est survenu", "L'e-mail n'a pas pu être envoyé. Réessaie dans un instant ou écris-nous sur WhatsApp."), {
      status: 500,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  }

  await admin
    .from("cartes_cadeaux")
    .update({ envoi_statut: "envoye", envoye_at: new Date().toISOString() })
    .eq("code", code)
    .eq("send_token", token);

  return new Response(page("C'est envoyé !", `${carte.destinataire_nom} va recevoir sa carte cadeau par e-mail dans quelques instants.`), {
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}
