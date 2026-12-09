import { createAdminClient } from "@/lib/supabase/admin";

// Lien "Changer la date" de l'e-mail acheteur — formulaire public (pas de
// login, jeton send_token dans l'URL) pour reprogrammer l'envoi de l'e-mail
// bénéficiaire (demande de Mélanie, 2026-12-09).
function layout(title: string, body: string) {
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${title}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>body{font-family:'DM Sans',Helvetica,Arial,sans-serif;background:#E9E4DC;color:#2E2620;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0}
.card{background:#F3E8D6;border-radius:24px;padding:40px 32px;max-width:420px;width:100%;box-sizing:border-box;text-align:center;box-shadow:0 18px 40px rgba(62,46,34,0.12)}
h1{font-size:22px;margin:0 0 10px}p{font-size:15px;line-height:1.5;color:#5A4A3C;margin:0 0 20px}
input[type=date]{width:100%;box-sizing:border-box;padding:12px 14px;border-radius:12px;border:1.5px solid #DECBA9;font-size:16px;margin-bottom:16px}
button{width:100%;min-height:48px;border:none;border-radius:999px;background:#3E2E22;color:#F3E8D6;font-weight:700;font-size:15px;cursor:pointer}</style></head>
<body><div class="card">${body}</div></body></html>`;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code") || "";
  const token = url.searchParams.get("token") || "";
  if (!code || !token) {
    return new Response(layout("Lien invalide", "<h1>Lien invalide</h1><p>Il manque des informations dans ce lien.</p>"), {
      status: 400,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  }

  const admin = createAdminClient();
  const { data: carte } = await admin.from("cartes_cadeaux").select("*").eq("code", code).eq("send_token", token).maybeSingle();
  if (!carte) {
    return new Response(layout("Lien invalide", "<h1>Lien invalide</h1><p>Ce lien ne correspond à aucune carte cadeau.</p>"), {
      status: 404,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  }
  if (carte.envoi_statut === "envoye") {
    return new Response(
      layout("Déjà envoyée", `<h1>Déjà envoyée</h1><p>La carte a déjà été envoyée à ${carte.destinataire_nom}, la date ne peut plus être changée.</p>`),
      { headers: { "Content-Type": "text/html; charset=utf-8" } }
    );
  }

  const body = `
    <h1>Changer la date d'envoi</h1>
    <p>${carte.destinataire_nom} recevra sa carte cadeau par e-mail à la nouvelle date choisie.</p>
    <form method="POST">
      <input type="hidden" name="code" value="${code}">
      <input type="hidden" name="token" value="${token}">
      <input type="date" name="date" value="${carte.date_envoi || ""}" required>
      <button type="submit">Valider la nouvelle date</button>
    </form>`;
  return new Response(layout("Changer la date d'envoi", body), { headers: { "Content-Type": "text/html; charset=utf-8" } });
}

export async function POST(request: Request) {
  const form = await request.formData();
  const code = String(form.get("code") || "");
  const token = String(form.get("token") || "");
  const date = String(form.get("date") || "");

  if (!code || !token || !date) {
    return new Response(layout("Erreur", "<h1>Erreur</h1><p>Il manque des informations.</p>"), {
      status: 400,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  }

  const admin = createAdminClient();
  const { data: carte } = await admin.from("cartes_cadeaux").select("*").eq("code", code).eq("send_token", token).maybeSingle();
  if (!carte || carte.envoi_statut === "envoye") {
    return new Response(layout("Impossible", "<h1>Impossible</h1><p>Cette carte ne peut plus être reprogrammée.</p>"), {
      status: 400,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  }

  await admin.from("cartes_cadeaux").update({ date_envoi: date }).eq("code", code).eq("send_token", token);

  const d = new Date(date + "T00:00:00");
  const dateFr = d.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
  return new Response(
    layout("C'est modifié", `<h1>C'est modifié !</h1><p>${carte.destinataire_nom} recevra sa carte cadeau le ${dateFr}.</p>`),
    { headers: { "Content-Type": "text/html; charset=utf-8" } }
  );
}
