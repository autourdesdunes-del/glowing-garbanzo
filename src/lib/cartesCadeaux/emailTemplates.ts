import { AGENCY_CONTACT, CRM_APP_URL } from "@/lib/constants";

// Les deux e-mails de carte cadeau (acheteur + beneficiaire), adaptes des
// maquettes validees (artboards EmailCadeauOffert / EmailCadeauRecu) —
// demande de Melanie, 2026-12-09. Simplifies et passes au vouvoiement le
// 2026-12-17 — demande de Melanie.
//
// IMPORTANT : mise en page 100% en <table> (role="presentation"), jamais en
// flexbox/grid. Verifie en conditions reelles le 2026-12-17 : Gmail web
// supprime les declarations display:flex/flex-direction des styles en
// ligne, ce qui ecrasait toute la mise en page (texte tasse dans des
// colonnes etroites, blocs entiers invisibles). Les tables sont la seule
// methode fiable cote e-mail (Gmail web/mobile, Apple Mail, Outlook).

const THEME_CSS: Record<string, { skyFrom: string; skyTo: string; label: string }> = {
  nuit: { skyFrom: "#16294d", skyTo: "#0d1f3d", label: "Nuit à Gizeh" },
  mer: { skyFrom: "#0F5C56", skyTo: "#0a4440", label: "Mer Rouge" },
  desert: { skyFrom: "#B5703A", skyTo: "#8f5428", label: "Désert doré" },
};

function euros(n: number) {
  return `${n} €`;
}
export function fmtDateFr(dateStr: string | null) {
  if (!dateStr) return "--";
  // created_at vient de Supabase en timestamp complet ("...T10:36:11+00:00") ;
  // date_expiration est une simple date ("YYYY-MM-DD") qui a besoin du suffixe
  // pour ne pas être interprétée en UTC minuit la veille — bug trouvé le
  // 2026-12-16 : "Payé via PayPal le Invalid Date" sur l'e-mail acheteur.
  const d = new Date(dateStr.includes("T") ? dateStr : dateStr + "T00:00:00");
  return d.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
}
function maskEmail(email: string) {
  const at = email.indexOf("@");
  if (at < 0) return email;
  return `${email.slice(0, at)}@••••${email.slice(email.lastIndexOf("."))}`;
}

// --- Petits blocs de mise en page reutilisables, en table ---

function spacer(h: number) {
  return `<tr><td style="height:${h}px;line-height:${h}px;font-size:1px">&nbsp;</td></tr>`;
}

function section(innerHtml: string, padding = "0 24px") {
  return `<tr><td style="padding:${padding}">${innerHtml}</td></tr>`;
}

// Le visuel etait auparavant dessine en CSS pur (position absolute,
// clip-path, aspect-ratio) : Gmail et Outlook n'appliquent pas ce genre de
// CSS dans un e-mail, donc la carte ne s'affichait pas du tout chez le
// destinataire. Remplace par une image PNG generee cote serveur (route
// /api/cartes-cadeaux/card-image, meme principe que le QR code), avec le
// texte (nom, montant) toujours present dans l'attribut alt — demande de
// Melanie, 2026-12-16.
function cardImageHtml(theme: string, destinataireNom: string, montant: number) {
  const imgUrl = `${CRM_APP_URL}/api/cartes-cadeaux/card-image?theme=${encodeURIComponent(theme)}&nom=${encodeURIComponent(destinataireNom)}&montant=${encodeURIComponent(montant)}`;
  return `<img src="${imgUrl}" alt="Carte cadeau Autour des Dunes, ${euros(montant)}, pour ${destinataireNom}" width="552" style="display:block;width:100%;max-width:552px;height:auto;border-radius:20px">`;
}

function pdfRowHtml(code: string) {
  // Encadre cliquable (ouvre/telecharge le PDF via la route /pdf, qui le
  // regenere a la volee depuis la base) — il ne menait nulle part avant,
  // demande de Melanie, 2026-12-18.
  const pdfUrl = `${CRM_APP_URL}/api/cartes-cadeaux/pdf?code=${encodeURIComponent(code)}`;
  return `
  <a href="${pdfUrl}" style="display:block;text-decoration:none;color:inherit">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FFFFFF;border:1.5px solid #DECBA9;border-radius:16px">
    <tr>
      <td width="44" style="padding:12px 0 12px 14px">
        <table role="presentation" cellpadding="0" cellspacing="0"><tr><td width="44" height="52" align="center" valign="middle" style="background:#B4412F;border-radius:8px;color:#FFFFFF;font-size:12px;font-weight:700;letter-spacing:1px;font-family:'DM Sans',Helvetica,Arial,sans-serif">PDF</td></tr></table>
      </td>
      <td style="padding:12px 14px" valign="middle">
        <div style="font-size:15px;font-weight:700;color:#2E2620">Carte-cadeau-${code}.pdf</div>
        <div style="font-size:13px;color:#76644F;margin-top:2px">Pièce jointe · format A4, prête à imprimer · appuyez pour ouvrir</div>
      </td>
      <td width="24" align="right" style="padding:12px 14px 12px 0" valign="middle">
        <span style="font-size:18px;color:#B9965F">›</span>
      </td>
    </tr>
  </table>
  </a>`;
}

function ctaButtonHtml(href: string, label: string, bg: string, color: string) {
  return `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
    <tr><td align="center" style="background:${bg};border-radius:999px">
      <a href="${href}" style="display:block;padding:16px 20px;font-family:'DM Sans',Helvetica,Arial,sans-serif;font-weight:700;font-size:16px;color:${color};text-decoration:none">${label}</a>
    </td></tr>
  </table>`;
}

function footerHtml(lignes: string[]) {
  return `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #DECBA9">
    <tr><td style="padding:18px 24px 26px;font-family:'DM Sans',Helvetica,Arial,sans-serif;font-size:13px;line-height:1.6;color:#76644F">
      ${lignes.map((l) => `${l}<br>`).join("\n      ")}
      Autour des Dunes · Hurghada, Égypte · <a href="https://www.autourdesduneshurghada.com/carte-cadeau/" style="color:#76644F">Conditions de la carte cadeau</a> · <a href="https://www.instagram.com/${AGENCY_CONTACT.instagram}/" style="color:#76644F">Instagram</a>
    </td></tr>
  </table>`;
}

function wrapEmail(innerRows: string) {
  return `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#E9E4DC">
  <tr>
    <td align="center" style="padding:32px 12px">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#F3E8D6;border-radius:26px;font-family:'DM Sans',Helvetica,Arial,sans-serif;color:#2E2620">
        ${innerRows}
      </table>
    </td>
  </tr>
</table>`;
}

export type CarteCadeauEmailData = {
  code: string;
  token: string;
  montant: number;
  destinataireNom: string;
  destinataireEmail: string;
  acheteurNom: string;
  acheteurEmail: string;
  messagePersonnel: string;
  theme: string;
  dateExpiration: string | null;
  dateEnvoi: string | null;
  envoiImmediat: boolean;
  envoiMode: "moi_meme" | "programmee";
  paiementMode: string;
  paypalOrderId: string;
  createdAt: string;
};

export function renderBuyerEmail(d: CarteCadeauEmailData): { subject: string; html: string } {
  const themeLabel = (THEME_CSS[d.theme] || THEME_CSS.nuit).label;
  const subject = `Votre carte cadeau pour ${d.destinataireNom} est prête`;

  const envoiInner = d.envoiMode === "moi_meme"
    ? `
      <div style="font-size:12px;font-weight:700;letter-spacing:2px;color:#F1D592">À VOUS DE L'OFFRIR</div>
      <div style="font-size:22px;font-weight:800;line-height:1.2;margin-top:8px">${d.destinataireNom} ne reçoit rien automatiquement.</div>
      <div style="font-size:14px;line-height:1.5;color:#CFD9EA;margin-top:8px">Imprimez la carte ci-dessous ou transférez le PDF vous-même, quand vous le souhaitez.</div>`
    : d.envoiImmediat
    ? `
      <div style="font-size:12px;font-weight:700;letter-spacing:2px;color:#F1D592">ENVOYÉE</div>
      <div style="font-size:22px;font-weight:800;line-height:1.2;margin-top:8px">${d.destinataireNom} l'a déjà reçue par e-mail.</div>
      <div style="font-size:14px;line-height:1.5;color:#CFD9EA;margin-top:8px">Avec votre petit mot, à l'adresse ${maskEmail(d.destinataireEmail)}.</div>`
    : `
      <div style="font-size:12px;font-weight:700;letter-spacing:2px;color:#F1D592">ENVOI PROGRAMMÉ</div>
      <div style="font-size:22px;font-weight:800;line-height:1.2;margin-top:8px">${d.destinataireNom} la recevra par e-mail le ${fmtDateFr(d.dateEnvoi)}.</div>
      <div style="font-size:14px;line-height:1.5;color:#CFD9EA;margin-top:8px">Avec votre petit mot, à l'adresse ${maskEmail(d.destinataireEmail)}. Vous pouvez changer la date ou l'envoyer tout de suite.</div>
      <div style="margin-top:14px">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
          <td width="50%" style="padding-right:4px">${ctaButtonHtml(`${CRM_APP_URL}/api/cartes-cadeaux/envoyer-maintenant?code=${encodeURIComponent(d.code)}&token=${encodeURIComponent(d.token)}`, "Envoyer maintenant", "#F1D592", "#0B1E3A")}</td>
          <td width="50%" style="padding-left:4px">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="border:1.5px solid rgba(241,213,146,0.7);border-radius:999px">
              <a href="${CRM_APP_URL}/api/cartes-cadeaux/changer-date?code=${encodeURIComponent(d.code)}&token=${encodeURIComponent(d.token)}" style="display:block;padding:14.5px 16px;font-weight:700;font-size:16px;color:#F1D592;text-decoration:none">Changer la date</a>
            </td></tr></table>
          </td>
        </tr></table>
      </div>`;

  const rows = [
    section(
      `<div style="font-size:13px;font-weight:700;letter-spacing:4px;color:#8A5A34;padding-top:28px">AUTOUR DES DUNES</div>
       <table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:12px"><tr><td style="background:#DDEBD3;color:#2F5E2C;border-radius:999px;padding:6px 14px;font-size:13px;font-weight:700">✓ Paiement confirmé · ${euros(d.montant)}</td></tr></table>
       <div style="font-family:'Bricolage Grotesque',Helvetica,Arial,sans-serif;font-weight:800;font-size:32px;line-height:1.15;letter-spacing:-0.5px;margin-top:10px">Merci ${d.acheteurNom}, ${d.destinataireNom} va adorer.</div>`
    ),
    spacer(18),
    section(cardImageHtml(d.theme, d.destinataireNom, d.montant)),
    spacer(22),
    section(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0B1E3A;color:#FFFFFF;border-radius:22px"><tr><td style="padding:20px">${envoiInner}</td></tr></table>`),
    spacer(20),
    section(pdfRowHtml(d.code)),
    spacer(18),
    section(`
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FFFFFF;border-radius:20px">
        <tr><td style="padding:18px 20px">
          <div style="font-size:17px;font-weight:700">Votre reçu</div>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:10px"><tr>
            <td style="font-size:15px">Carte cadeau « ${themeLabel} » pour ${d.destinataireNom}</td>
            <td align="right" style="font-size:15px;font-weight:700;white-space:nowrap">${euros(d.montant)}</td>
          </tr></table>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:8px"><tr>
            <td style="font-size:14px;color:#5A4A3C">Code</td>
            <td align="right" style="font-size:14px;color:#5A4A3C;white-space:nowrap">${d.code}</td>
          </tr></table>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:6px"><tr>
            <td style="font-size:14px;color:#5A4A3C">Valable jusqu'au</td>
            <td align="right" style="font-size:14px;color:#5A4A3C;white-space:nowrap">${fmtDateFr(d.dateExpiration)}</td>
          </tr></table>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:10px;border-top:1px solid #EADCC4"><tr>
            <td style="font-size:14px;color:#5A4A3C;padding-top:10px">Payé via ${d.paiementMode} le ${fmtDateFr(d.createdAt)}</td>
            <td align="right" style="font-size:14px;color:#5A4A3C;white-space:nowrap;padding-top:10px">n° ${d.paypalOrderId || "--"}</td>
          </tr></table>
        </td></tr>
      </table>`),
    spacer(24),
    section(`
      <div style="font-size:15px;line-height:1.55">Une question sur votre carte ? Nous vous répondons sur WhatsApp au <b>${AGENCY_CONTACT.whatsapp}</b>, tous les jours de 9h à 22h (heure d'Égypte), soit de 8h à 21h en France.</div>
      <div style="margin-top:10px"><a href="https://www.autourdesduneshurghada.com/carte-cadeau/" style="font-weight:700;color:#3E2E22;text-decoration:underline">Offrir une autre carte</a></div>`),
    spacer(20),
    `<tr><td>${footerHtml([`Carte valable 12 mois sur toutes nos activités et excursions, utilisable en plusieurs fois, non remboursable.`])}</td></tr>`,
  ].join("\n");

  return { subject, html: wrapEmail(rows) };
}

export function renderRecipientEmail(d: CarteCadeauEmailData): { subject: string; html: string } {
  const subject = `${d.destinataireNom}, ${d.acheteurNom} vous offre un cadeau 🎁`;
  const qrUrl = `${CRM_APP_URL}/api/cartes-cadeaux/qrcode?code=${encodeURIComponent(d.code)}`;

  const messageBlock = d.messagePersonnel
    ? `${spacer(18)}${section(`
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FFFDF8;border-radius:20px">
        <tr><td style="padding:20px 22px">
          <div style="font-size:12px;font-weight:700;letter-spacing:2px;color:#8A5A34">LE PETIT MOT DE ${d.acheteurNom.toUpperCase()}</div>
          <div style="font-family:'Great Vibes',cursive;font-size:30px;line-height:1.25;color:#3E2E22;margin-top:8px">${d.messagePersonnel}</div>
        </td></tr>
      </table>`)}`
    : "";

  const rows = [
    section(
      `<div style="font-size:13px;font-weight:700;letter-spacing:4px;color:#8A5A34;padding-top:28px">AUTOUR DES DUNES</div>
       <div style="font-size:16px;color:#76644F;margin-top:12px">${d.destinataireNom}, quelqu'un pense à vous…</div>
       <div style="font-family:'Bricolage Grotesque',Helvetica,Arial,sans-serif;font-weight:800;font-size:32px;line-height:1.15;letter-spacing:-0.5px;margin-top:6px">${d.acheteurNom} vous offre un bout d'Égypte.</div>`
    ),
    spacer(18),
    section(cardImageHtml(d.theme, d.destinataireNom, d.montant)),
    messageBlock,
    spacer(20),
    section(`
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
        <td style="border:2px dashed #B9965F;border-radius:18px;background:#FFFFFF;padding:14px 16px" valign="top">
          <div style="font-size:12px;font-weight:700;letter-spacing:2px;color:#8A5A34">VOTRE CODE CADEAU</div>
          <div style="font-family:'Bricolage Grotesque',Helvetica,Arial,sans-serif;font-size:24px;font-weight:800;letter-spacing:1px;white-space:nowrap;margin-top:4px">${d.code}</div>
          <div style="font-size:13px;color:#5A4A3C;margin-top:4px">Solde ${euros(d.montant)} · valable jusqu'au ${fmtDateFr(d.dateExpiration)}</div>
        </td>
        <td width="100" style="padding-left:10px" valign="top">
          <table role="presentation" width="100" cellpadding="0" cellspacing="0" style="background:#FFFFFF;border-radius:18px"><tr><td align="center" style="padding:14px 8px">
            <img src="${qrUrl}" width="64" height="64" alt="QR code de la carte" style="width:64px;height:64px;border-radius:8px;display:block;margin:0 auto">
            <div style="font-size:11px;color:#76644F;margin-top:6px">Scannez-moi</div>
          </td></tr></table>
        </td>
      </tr></table>`),
    spacer(18),
    section(ctaButtonHtml(`https://www.autourdesduneshurghada.com/catalogue/?carte=${encodeURIComponent(d.code)}`, "Choisir votre activité", "#3E2E22", "#F3E8D6")),
    spacer(12),
    section(pdfRowHtml(d.code)),
    spacer(24),
    section(`
      <div style="font-size:15px;line-height:1.55">Choisissez votre activité, indiquez votre code au moment de réserver (ou envoyez-le-nous sur WhatsApp), et nous venons vous chercher à votre hôtel.</div>
      <div style="font-size:15px;line-height:1.55;margin-top:10px">Une question, une envie précise ? Une conseillère francophone vous aide à choisir, tous les jours de 9h à 22h (heure d'Égypte), soit de 8h à 21h en France.</div>
      <div style="margin-top:10px"><a href="https://wa.me/${AGENCY_CONTACT.whatsapp.replace("+", "")}" style="font-weight:700;color:#3E2E22;text-decoration:underline">WhatsApp ${AGENCY_CONTACT.whatsapp}</a></div>`),
    spacer(20),
    `<tr><td>${footerHtml([
      `Carte cadeau n° ${d.code} offerte par ${d.acheteurNom} · ${euros(d.montant)} · valable jusqu'au ${fmtDateFr(d.dateExpiration)} sur toutes nos activités et excursions, utilisable en plusieurs fois.`,
    ])}</td></tr>`,
  ].join("\n");

  return { subject, html: wrapEmail(rows) };
}
