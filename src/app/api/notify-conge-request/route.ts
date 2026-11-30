import { Resend } from "resend";
import { createClient as createServerClient } from "@/lib/supabase/server";
import { MELANIE_ALERT_EMAIL } from "@/lib/constants";

// Email envoyé à Mélanie dès qu'une employée soumet une demande de congé
// (demande du 2026-09-29) — en plus de la notif dans l'app (voir
// CongeDemandeAlert.tsx). Appelé côté client juste après l'insert dans
// `conges` (requestConge, PlanningRHView.tsx), donc un seul appel par
// demande même si elle couvre plusieurs jours (une ligne par jour en base).

function fmt(dateStr: string) {
  return new Date(dateStr + "T00:00:00").toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

export async function POST(request: Request) {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return Response.json({ error: "Non authentifié." }, { status: 401 });
  }

  const { employeNom, dateDebut, dateFin, motif } = await request.json();
  if (!employeNom || !dateDebut || !dateFin) {
    return Response.json({ error: "Champs manquants." }, { status: 400 });
  }

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    return Response.json({ ok: true, skipped: "RESEND_API_KEY non configurée" });
  }

  const periode = dateDebut === dateFin ? fmt(dateDebut) : `du ${fmt(dateDebut)} au ${fmt(dateFin)}`;

  try {
    const resend = new Resend(apiKey);
    // "onboarding@resend.dev" (domaine de test Resend) ne délivre qu'à
    // l'adresse du compte Resend lui-même — jamais à MELANIE_ALERT_EMAIL,
    // ce qui faisait échouer cet email en silence depuis toujours (403
    // jamais vérifié ci-dessous, constaté le 2026-11-30 avec le récap
    // hebdo qui a le même souci). Domaine autourdesduneshurghada.com
    // vérifié dans Resend depuis le 2026-11-03 : on l'utilise à la place.
    const { error } = await resend.emails.send({
      from: "Autour des Dunes CRM <crm@autourdesduneshurghada.com>",
      to: MELANIE_ALERT_EMAIL,
      subject: `Nouvelle demande de congé — ${employeNom}`,
      text: `${employeNom} a demandé un congé ${periode}.${motif ? `\n\nMotif : ${motif}` : ""}\n\nÀ valider dans le CRM (Planning équipe > Congés).`,
    });
    if (error) return Response.json({ ok: false, error: error.message }, { status: 502 });
    return Response.json({ ok: true });
  } catch {
    return Response.json({ ok: false }, { status: 500 });
  }
}
