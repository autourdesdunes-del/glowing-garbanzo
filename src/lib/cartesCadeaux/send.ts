import { Resend } from "resend";
import { CarteCadeau } from "@/lib/types";
import { buildCarteCadeauPdfBuffer } from "./pdf";
import { renderBuyerEmail, renderRecipientEmail, CarteCadeauEmailData } from "./emailTemplates";

// Envoi des deux e-mails de carte cadeau (acheteur + bénéficiaire), appelés
// depuis le webhook d'achat, la route "envoyer maintenant" et le cron
// d'envois programmés — un seul endroit pour ne pas dupliquer le rendu PDF
// et HTML (demande de Mélanie, 2026-12-09).

function toEmailData(carte: CarteCadeau, envoiImmediat: boolean): CarteCadeauEmailData {
  return {
    code: carte.code,
    token: carte.send_token,
    montant: carte.montant_initial,
    destinataireNom: carte.destinataire_nom,
    destinataireEmail: carte.destinataire_email,
    acheteurNom: carte.acheteur_nom,
    acheteurEmail: carte.acheteur_email,
    messagePersonnel: carte.message_personnel,
    theme: carte.theme,
    dateExpiration: carte.date_expiration,
    dateEnvoi: carte.date_envoi,
    envoiImmediat,
    envoiMode: carte.envoi_mode,
    paiementMode: carte.paiement_mode,
    paypalOrderId: carte.paypal_order_id,
    createdAt: carte.created_at,
  };
}

async function buildPdf(carte: CarteCadeau) {
  return buildCarteCadeauPdfBuffer({
    code: carte.code,
    montant: carte.montant_initial,
    destinataireNom: carte.destinataire_nom,
    acheteurNom: carte.acheteur_nom,
    messagePersonnel: carte.message_personnel,
    theme: carte.theme,
    dateExpiration: carte.date_expiration,
    createdAt: carte.created_at,
  });
}

export async function sendBuyerConfirmationEmail(carte: CarteCadeau, envoiImmediat: boolean) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return { ok: false, skipped: "RESEND_API_KEY non configurée" };
  if (!carte.acheteur_email) return { ok: false, skipped: "pas d'e-mail acheteur" };

  const resend = new Resend(apiKey);
  const pdf = await buildPdf(carte);
  const { subject, html } = renderBuyerEmail(toEmailData(carte, envoiImmediat));

  const { error } = await resend.emails.send({
    from: "Autour des Dunes <cadeaux@autourdesduneshurghada.com>",
    to: carte.acheteur_email,
    subject,
    html,
    attachments: [{ filename: `Carte-cadeau-${carte.code}.pdf`, content: pdf }],
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function sendRecipientGiftEmail(carte: CarteCadeau) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return { ok: false, skipped: "RESEND_API_KEY non configurée" };
  // Garde-fou : une carte "je l'offre moi-même" ne doit jamais partir toute
  // seule vers le bénéficiaire, même si cette fonction est appelée par
  // erreur (lien "Envoyer maintenant" deviné, cron mal filtré...) —
  // demande de Mélanie, 2026-12-17.
  if (carte.envoi_mode === "moi_meme") return { ok: false, skipped: "carte à offrir par l'acheteur lui-même" };
  if (!carte.destinataire_email) return { ok: false, skipped: "pas d'e-mail bénéficiaire" };

  const resend = new Resend(apiKey);
  const pdf = await buildPdf(carte);
  const { subject, html } = renderRecipientEmail(toEmailData(carte, true));

  const { error } = await resend.emails.send({
    from: `${carte.acheteur_nom || "Autour des Dunes"} via Autour des Dunes <cadeaux@autourdesduneshurghada.com>`,
    to: carte.destinataire_email,
    subject,
    html,
    attachments: [{ filename: `Carte-cadeau-${carte.code}.pdf`, content: pdf }],
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}
