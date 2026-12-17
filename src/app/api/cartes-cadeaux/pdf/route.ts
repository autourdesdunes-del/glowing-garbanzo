import { createAdminClient } from "@/lib/supabase/admin";
import { CarteCadeau } from "@/lib/types";
import { buildCarteCadeauPdfBuffer } from "@/lib/cartesCadeaux/pdf";

// Sert le PDF de la carte cadeau en public (ouverture/telechargement direct
// depuis l'encadre "PDF" des e-mails, qui n'etait jusque-la pas cliquable —
// demande de Melanie, 2026-12-18. Regenere le PDF a la volee a partir des
// donnees en base (meme logique que pour l'e-mail), pas besoin de stocker
// le fichier.
export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code") || "";
  if (!code) {
    return new Response("Missing code", { status: 400 });
  }

  const admin = createAdminClient();
  const { data: carte, error } = await admin
    .from("cartes_cadeaux")
    .select("*")
    .eq("code", code)
    .maybeSingle();

  if (error || !carte) {
    return new Response("Carte introuvable", { status: 404 });
  }

  const c = carte as CarteCadeau;
  const pdf = await buildCarteCadeauPdfBuffer({
    code: c.code,
    montant: c.montant_initial,
    destinataireNom: c.destinataire_nom,
    acheteurNom: c.acheteur_nom,
    messagePersonnel: c.message_personnel,
    theme: c.theme,
    dateExpiration: c.date_expiration,
    createdAt: c.created_at,
  });

  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="Carte-cadeau-${c.code}.pdf"`,
      "Cache-Control": "private, max-age=3600",
    },
  });
}
