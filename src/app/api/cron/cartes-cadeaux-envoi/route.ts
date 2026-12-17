import { createClient as createServerClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { CarteCadeau } from "@/lib/types";
import { sendRecipientGiftEmail } from "@/lib/cartesCadeaux/send";

// Envoie l'e-mail bénéficiaire des cartes cadeaux dont la date d'envoi
// programmée est arrivée (cf. vercel.json) — même garde d'authentification
// que les autres crons (CRON_SECRET, avec repli "direction" pour un
// déclenchement manuel), demande de Mélanie, 2026-12-09.
export async function GET(request: Request) {
  const auth = request.headers.get("authorization");
  const admin = createAdminClient();
  const cronOk = !!process.env.CRON_SECRET && auth === `Bearer ${process.env.CRON_SECRET}`;
  if (!cronOk) {
    const supabase = await createServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    const { data: profile } = user
      ? await admin.from("profiles").select("role").eq("id", user.id).maybeSingle()
      : { data: null };
    if (profile?.role !== "direction") {
      return Response.json({ error: "Non autorisé." }, { status: 401 });
    }
  }

  const today = new Date().toLocaleDateString("en-CA");
  const { data: cartes, error } = await admin
    .from("cartes_cadeaux")
    .select("*")
    .eq("envoi_statut", "en_attente")
    .eq("envoi_mode", "programmee")
    .lte("date_envoi", today);

  if (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }

  const resultats = [];
  for (const carte of (cartes || []) as CarteCadeau[]) {
    const result = await sendRecipientGiftEmail(carte);
    if (result.ok) {
      await admin
        .from("cartes_cadeaux")
        .update({ envoi_statut: "envoye", envoye_at: new Date().toISOString() })
        .eq("code", carte.code);
    }
    resultats.push({ code: carte.code, ...result });
  }

  return Response.json({ today, resultats });
}
