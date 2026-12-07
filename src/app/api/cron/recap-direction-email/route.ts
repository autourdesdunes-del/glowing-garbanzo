import { Resend } from "resend";
import { createClient as createServerClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { construireRecapDirection } from "@/lib/recapDirection";
import { mondayOf } from "@/lib/recapHebdoDates";
import { MELANIE_ALERT_EMAIL } from "@/lib/constants";

// Email hebdo personnel de Mélanie — tous les lundis 8h (voir vercel.json) :
// ce qui avance / ce qui est en retard dans l'agence. Demande du
// 2026-11-30. Même garde d'autorisation que recap-hebdo-email (cron OU
// session direction, voir ce fichier pour le contexte : le bouton "Run"
// manuel de Vercel n'envoie pas CRON_SECRET).
function fmtDDMM(dateStr: string) {
  const d = new Date(dateStr + "T00:00:00");
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function euros(n: number) {
  return Math.round(n).toLocaleString("fr-FR") + " €";
}

function construireHtml(data: Awaited<ReturnType<typeof construireRecapDirection>>) {
  const { enRetard, stats, activites, instagram, conversion } = data;

  const ligneRetard = (label: string, valeur: string | number, ok: boolean) => `
    <tr>
      <td style="padding:6px 0;font-size:13px;color:#171717;">${label}</td>
      <td style="padding:6px 0;font-size:13px;text-align:right;font-weight:600;color:${ok ? "#1D9E75" : "#C0392B"};">${valeur}</td>
    </tr>`;

  const ligneActivite = (nom: string, actuel: number, precedent: number) => `
    <tr><td style="padding:4px 0;font-size:12.5px;color:#171717;">${nom}</td><td style="padding:4px 0;font-size:12.5px;text-align:right;color:#666;">${actuel} <span style="color:#999;">(${precedent} le mois précédent)</span></td></tr>`;

  const lignePost = (p: { posted_at: string; media_type: string; views: number | null; likes: number; saved: number; shares: number; comments: number }) => `
    <tr><td style="padding:4px 0;font-size:12px;color:#171717;">${fmtDDMM(p.posted_at.slice(0, 10))} · ${p.media_type}</td>
    <td style="padding:4px 0;font-size:12px;text-align:right;color:#666;">${p.views != null ? `${p.views} vues · ` : ""}❤️${p.likes} 🔖${p.saved} ↗️${p.shares} 💬${p.comments}</td></tr>`;

  return `
  <div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:0 auto;">
    <div style="background:#5C2A1D;padding:18px 22px;border-radius:12px 12px 0 0;">
      <p style="margin:0;color:#C9973E;font-size:11px;text-transform:uppercase;letter-spacing:0.06em;">Autour des Dunes — récap direction</p>
      <p style="margin:4px 0 0;color:#fff;font-size:16px;font-weight:600;">Ta semaine, lundi ${fmtDDMM(data.semaineDebut)}</p>
    </div>
    <div style="background:#fff;border:1px solid #eee;border-top:none;border-radius:0 0 12px 12px;padding:22px;">

      <p style="margin:0 0 10px;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.04em;color:#8B4531;">⏳ En retard — à traiter</p>
      <table style="width:100%;border-collapse:collapse;margin-bottom:18px;">
        <tbody>
          ${ligneRetard("Demandes de congé à valider", enRetard.congesEnAttente, enRetard.congesEnAttente === 0)}
          ${ligneRetard("Remboursements en attente", enRetard.remboursementsEnAttente, enRetard.remboursementsEnAttente === 0)}
          ${ligneRetard("Salaires du mois pas rentrés", enRetard.salairesManquants.length ? enRetard.salairesManquants.join(", ") : "0", enRetard.salairesManquants.length === 0)}
          ${ligneRetard("Planning équipe (< 2 mois d'avance)", enRetard.planningEnRetard.length ? enRetard.planningEnRetard.join(", ") : "0", enRetard.planningEnRetard.length === 0)}
        </tbody>
      </table>

      <p style="margin:0 0 10px;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.04em;color:#8B4531;">📞 Prospection — semaine dernière</p>
      <table style="width:100%;border-collapse:collapse;margin-bottom:6px;">
        <tbody>
          <tr><td style="padding:4px 0;font-size:13px;color:#171717;">Nouveaux prospects (dédoublonnés)</td><td style="padding:4px 0;font-size:13px;text-align:right;font-weight:600;">${conversion.nouveauxContactsNets}</td></tr>
          <tr><td style="padding:4px 0;font-size:13px;color:#171717;">Dont déjà confirmés</td><td style="padding:4px 0;font-size:13px;text-align:right;font-weight:600;">${conversion.dontConfirmes}</td></tr>
        </tbody>
      </table>
      <p style="margin:0 0 18px;font-size:10.5px;color:#999;">${conversion.nouveauxContactsBruts} contacts bruts dans le CRM, dont ${conversion.doublonsDetectes} doublon${conversion.doublonsDetectes > 1 ? "s" : ""} détecté${conversion.doublonsDetectes > 1 ? "s" : ""} (même nom complet qu'un client déjà existant) retiré${conversion.doublonsDetectes > 1 ? "s" : ""} du total. D'autres doublons peuvent exister sous un prénom/surnom différent, non détectables automatiquement.</p>

      <p style="margin:0 0 10px;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.04em;color:#8B4531;">📊 Stats agence</p>
      <p style="margin:0 0 4px;font-size:13px;color:#171717;">CA mois en cours : <strong>${euros(stats.moisActuel.ca)}</strong> — ${stats.moisActuel.ventes} ventes</p>
      <p style="margin:0 0 10px;font-size:11px;color:#999;">Mois précédent (complet) : ${euros(stats.moisPrecedent.ca)} — ${stats.moisPrecedent.ventes} ventes</p>
      <table style="width:100%;border-collapse:collapse;margin-bottom:18px;">
        <tbody>
          <tr><td style="padding:4px 0;font-size:13px;color:#171717;">Réservations rentrées sem. dernière</td><td style="padding:4px 0;font-size:13px;text-align:right;font-weight:600;">${stats.resasSemaineDerniere}</td></tr>
          <tr><td style="padding:4px 0;font-size:13px;color:#171717;">Relances sem. dernière (agence)</td><td style="padding:4px 0;font-size:13px;text-align:right;font-weight:600;">${stats.relancesSemaineDerniere}</td></tr>
          <tr><td style="padding:4px 0;font-size:13px;color:#171717;">Vérifs dossier sem. dernière (agence)</td><td style="padding:4px 0;font-size:13px;text-align:right;font-weight:600;">${stats.verifsSemaineDerniere}</td></tr>
        </tbody>
      </table>

      <p style="margin:0 0 6px;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.04em;color:#8B4531;">🏝️ Activités (mois en cours)</p>
      <p style="margin:10px 0 4px;font-size:12px;font-weight:600;color:#171717;">Top 5 plus vendues</p>
      <table style="width:100%;border-collapse:collapse;">${activites.topVentes.map((a) => ligneActivite(a.nom, a.actuel, a.precedent)).join("")}</table>
      <p style="margin:10px 0 4px;font-size:12px;font-weight:600;color:#171717;">Top 5 moins vendues</p>
      <table style="width:100%;border-collapse:collapse;">${activites.topMoinsVentes.map((a) => ligneActivite(a.nom, a.actuel, a.precedent)).join("")}</table>
      <p style="margin:10px 0 4px;font-size:12px;font-weight:600;color:#1D9E75;">▲ En hausse</p>
      <table style="width:100%;border-collapse:collapse;">${activites.enHausse.map((a) => ligneActivite(a.nom, a.actuel, a.precedent)).join("")}</table>
      <p style="margin:10px 0 4px 0;font-size:12px;font-weight:600;color:#C0392B;">▼ En baisse</p>
      <table style="width:100%;border-collapse:collapse;margin-bottom:18px;">${activites.enBaisse.map((a) => ligneActivite(a.nom, a.actuel, a.precedent)).join("")}</table>

      <p style="margin:0 0 6px;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.04em;color:#8B4531;">📣 Communication — Instagram</p>
      <p style="margin:0 0 8px;font-size:12px;color:#666;">${instagram.posts.length} publication${instagram.posts.length > 1 ? "s" : ""}, ${instagram.nStories} story/stories (semaine du ${fmtDDMM(data.semaineDerniereDebut)} au ${fmtDDMM(data.semaineDerniereFin)})</p>
      <table style="width:100%;border-collapse:collapse;">${instagram.posts.map(lignePost).join("")}</table>
      <p style="margin:12px 0 0;font-size:10.5px;color:#999;">TikTok, Pinterest, avis Google et articles du site ne sont pas encore connectés au CRM — à relancer plus tard.</p>
    </div>
  </div>`;
}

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

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return Response.json({ ok: true, skipped: "RESEND_API_KEY non configurée" });

  const today = new Date().toLocaleDateString("en-CA");
  const semaineDebut = mondayOf(today);

  const { data: etat } = await admin.from("recap_direction_etat").select("*").eq("semaine_debut", semaineDebut).maybeSingle();
  if (etat?.email_envoye) {
    return Response.json({ semaineDebut, skipped: "déjà envoyé cette semaine" });
  }

  const data = await construireRecapDirection(admin);
  const resend = new Resend(apiKey);
  const { error } = await resend.emails.send({
    from: "Autour des Dunes CRM <crm@autourdesduneshurghada.com>",
    to: MELANIE_ALERT_EMAIL,
    subject: `Ton récap direction de la semaine (${fmtDDMM(data.semaineDerniereDebut)} au ${fmtDDMM(data.semaineDerniereFin)})`,
    html: construireHtml(data),
  });
  if (error) {
    return Response.json({ semaineDebut, ok: false, error: error.message }, { status: 502 });
  }

  if (etat) {
    await admin.from("recap_direction_etat").update({ email_envoye: true }).eq("id", etat.id);
  } else {
    await admin.from("recap_direction_etat").insert({ semaine_debut: semaineDebut, email_envoye: true });
  }
  return Response.json({ semaineDebut, ok: true });
}
