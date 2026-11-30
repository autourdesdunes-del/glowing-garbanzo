import { Resend } from "resend";
import { createClient as createServerClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { RECAP_EMPLOYEES, RecapEmployee, construireRecap, mondayOf } from "@/lib/recapHebdo";
import { CATEGORIES, OBJECTIFS, messageEncouragement, messageActivitesAPousser, StatsCategories } from "@/lib/recapHebdoDates";
import { MELANIE_ALERT_EMAIL } from "@/lib/constants";

// Email hebdo du récap de motivation — tous les lundis 8h (voir
// vercel.json), demande de Mélanie, 2026-11-30 : même contenu que le popup
// RecapHebdoAssistant.tsx, envoyé en copie (cc) à Mélanie à chaque fois,
// un email par employée. Idempotent via recap_hebdo_etat.email_envoye —
// si le cron est relancé la même semaine, pas de doublon.
function fmtDDMM(dateStr: string) {
  const d = new Date(dateStr + "T00:00:00");
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function ligneCategorie(label: string, valeur: number, objectif: number, unite: string) {
  const atteint = valeur >= objectif;
  const couleur = atteint ? "#1D9E75" : "#C0392B";
  const deco = atteint ? "" : "text-decoration:underline;";
  return `
    <tr>
      <td style="padding:6px 0;font-size:13px;color:#171717;text-transform:capitalize;">${label}</td>
      <td style="padding:6px 0;font-size:13px;color:#171717;text-align:right;font-weight:600;">${valeur.toLocaleString("fr-FR", { maximumFractionDigits: 2 })}${unite}</td>
      <td style="padding:6px 0;font-size:12px;color:${couleur};text-align:right;${deco}">obj. ${objectif.toLocaleString("fr-FR")}${unite}</td>
    </tr>`;
}

function construireHtml(prenom: string, data: Awaited<ReturnType<typeof construireRecap>>) {
  const message = messageEncouragement(data.stats as StatsCategories, data.palier.suivant);
  const messageActivites = messageActivitesAPousser(data.aPousser);
  const lignes = CATEGORIES.map((c) => ligneCategorie(c.label, data.stats[c.key], OBJECTIFS[c.key], c.unite)).join("");

  return `
  <div style="font-family:Arial,Helvetica,sans-serif;max-width:480px;margin:0 auto;">
    <div style="background:#5C2A1D;padding:18px 22px;border-radius:12px 12px 0 0;">
      <p style="margin:0;color:#fff;font-size:15px;font-weight:600;">Ta progression — ${prenom}</p>
      <p style="margin:2px 0 0;color:#E8D4C4;font-size:12px;">récap de la semaine du ${fmtDDMM(data.recapDebut)} au ${fmtDDMM(data.recapFin)}</p>
    </div>
    <div style="background:#fff;border:1px solid #eee;border-top:none;border-radius:0 0 12px 12px;padding:22px;">
      <p style="margin:0 0 4px;font-size:13px;color:#666;">Niveau actuel : <strong style="color:#5C2A1D;">${data.palier.nom}</strong></p>
      <p style="margin:0 0 14px;font-size:26px;font-weight:600;color:#171717;">${data.points} <span style="font-size:13px;font-weight:400;color:#666;">points cette semaine</span></p>
      <p style="margin:0 0 18px;padding:10px 14px;background:#F2E6D2;border-radius:8px;font-size:13px;line-height:1.5;color:#171717;">${message}</p>
      <table style="width:100%;border-collapse:collapse;margin-bottom:18px;">
        <tbody>${lignes}</tbody>
      </table>
      ${
        messageActivites
          ? `<div style="border-top:1px solid #eee;padding-top:14px;">
              <p style="margin:0 0 6px;font-size:13px;font-weight:600;color:#5C2A1D;">Côté agence</p>
              <p style="margin:0;font-size:13px;line-height:1.5;color:#555;">${messageActivites}</p>
            </div>`
          : ""
      }
    </div>
  </div>`;
}

export async function GET(request: Request) {
  const auth = request.headers.get("authorization");
  const admin = createAdminClient();
  const cronOk = !!process.env.CRON_SECRET && auth === `Bearer ${process.env.CRON_SECRET}`;
  if (!cronOk) {
    // Le bouton "Run" manuel de Vercel (Cron Jobs) n'envoie pas l'en-tête
    // d'autorisation — seules les exécutions programmées l'ont (demande de
    // Mélanie, 2026-11-30, après un 401 constaté en testant ça). On
    // autorise donc aussi un déclenchement manuel par Mélanie elle-même,
    // via sa session CRM normale (même garde que les routes
    // /api/direction/*), pour pouvoir relancer l'envoi exceptionnellement
    // sans jamais avoir besoin de manipuler une clé secrète.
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

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return Response.json({ ok: true, skipped: "RESEND_API_KEY non configurée" });

  const resend = new Resend(apiKey);
  const today = new Date().toLocaleDateString("en-CA");
  const semaineDebut = mondayOf(today);

  const resultats = [];
  for (const prenom of RECAP_EMPLOYEES as readonly RecapEmployee[]) {
    const { data: profil } = await admin.from("profiles").select("id, email").eq("prenom", prenom).maybeSingle();
    if (!profil?.email) {
      resultats.push({ prenom, skipped: "pas d'email" });
      continue;
    }

    const { data: etat } = await admin
      .from("recap_hebdo_etat")
      .select("*")
      .eq("user_id", profil.id)
      .eq("semaine_debut", semaineDebut)
      .maybeSingle();
    if (etat?.email_envoye) {
      resultats.push({ prenom, skipped: "déjà envoyé cette semaine" });
      continue;
    }

    const data = await construireRecap(admin, prenom);
    // "onboarding@resend.dev" (domaine de test Resend) ne délivre qu'à
    // l'adresse du compte Resend lui-même, jamais à profil.email ni à
    // MELANIE_ALERT_EMAIL — 403 silencieux car .send() ne lève jamais
    // d'exception sur une erreur API, il faut lire `error` explicitement
    // (bug constaté le 2026-11-30, jamais vérifié jusqu'ici). Domaine
    // autourdesduneshurghada.com vérifié dans Resend : on l'utilise.
    const { error } = await resend.emails.send({
      from: "Autour des Dunes CRM <crm@autourdesduneshurghada.com>",
      to: profil.email,
      cc: MELANIE_ALERT_EMAIL,
      subject: `Ton récap de la semaine (${fmtDDMM(data.recapDebut)} au ${fmtDDMM(data.recapFin)}) — ${data.points} points`,
      html: construireHtml(prenom, data),
    });
    if (error) {
      resultats.push({ prenom, ok: false, error: error.message });
      continue;
    }

    if (etat) {
      await admin.from("recap_hebdo_etat").update({ email_envoye: true }).eq("id", etat.id);
    } else {
      await admin.from("recap_hebdo_etat").insert({ user_id: profil.id, semaine_debut: semaineDebut, email_envoye: true });
    }
    resultats.push({ prenom, ok: true });
  }

  return Response.json({ semaineDebut, resultats });
}
