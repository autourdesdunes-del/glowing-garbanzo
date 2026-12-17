import { AGENCY_CONTACT, CRM_APP_URL } from "@/lib/constants";

// Les deux e-mails de carte cadeau (acheteur + beneficiaire), adaptes des
// maquettes validees (artboards EmailCadeauOffert / EmailCadeauRecu) —
// demande de Melanie, 2026-12-09. Simplifies le 2026-12-17 (moins de blocs,
// plus d'espace, visuel de carte mis en avant) et passes au vouvoiement a
// cette meme date — demande de Melanie.

const THEME_CSS: Record<string, { skyFrom: string; skyTo: string; label: string }> = {
  nuit: { skyFrom: "#16294d", skyTo: "#0d1f3d", label: "Nuit à Gizeh" },
  mer: { skyFrom: "#0F5C56", skyTo: "#0a4440", label: "Mer Rouge" },
  desert: { skyFrom: "#B5703A", skyTo: "#8f5428", label: "Désert doré" },
};

function euros(n: number) {
  return `${n} €`;
}
function fmtDateFr(dateStr: string | null) {
  if (!dateStr) return "--";
  // created_at vient de Supabase en timestamp complet ("...T10:36:11+00:00") ;
  // date_expiration est une simple date ("YYYY-MM-DD") qui a besoin du suffixe
  // pour ne pas être interprétée en UTC minuit la veille — bug trouvé lors du
  // test du 2026-12-16 : "Payé via PayPal le Invalid Date" sur l'e-mail acheteur.
  const d = new Date(dateStr.includes("T") ? dateStr : dateStr + "T00:00:00");
  return d.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
}
function maskEmail(email: string) {
  const at = email.indexOf("@");
  if (at < 0) return email;
  return `${email.slice(0, at)}@••••${email.slice(email.lastIndexOf("."))}`;
}

// Le visuel etait auparavant dessine en CSS pur (position absolute,
// clip-path, aspect-ratio) : Gmail et Outlook n'appliquent pas ce genre de
// CSS dans un e-mail, donc la carte ne s'affichait pas du tout chez le
// destinataire. Remplace par une image PNG generee cote serveur (route
// /api/cartes-cadeaux/card-image, meme principe que le QR code), avec le
// texte (nom, montant) toujours present dans l'attribut alt — demande de
// Melanie, 2026-12-16. Mise en avant (plus grande, seule dans son bloc) le
// 2026-12-17 : c'est la premiere chose que la personne voit, elle doit etre
// aussi soignee que le PDF.
function cardVisualHtml(theme: string, destinataireNom: string, montant: number) {
  const imgUrl = `${CRM_APP_URL}/api/cartes-cadeaux/card-image?theme=${encodeURIComponent(theme)}&nom=${encodeURIComponent(destinataireNom)}&montant=${encodeURIComponent(montant)}`;
  return `
  <div style="width: 100%">
    <img src="${imgUrl}" alt="Carte cadeau Autour des Dunes, ${euros(montant)}, pour ${destinataireNom}" width="600" height="375" style="display: block; width: 100%; max-width: 600px; height: auto; border-radius: 20px; box-shadow: 0 18px 40px rgba(8,22,44,0.35)">
  </div>`;
}

function pdfRowHtml(code: string) {
  return `
  <div style="display: flex; align-items: center; gap: 12px; background: #FFFFFF; border: 1.5px solid #DECBA9; border-radius: 16px; padding: 12px 14px">
    <span style="width: 44px; height: 52px; flex-shrink: 0; border-radius: 8px; background: #B4412F; color: #FFFFFF; display: flex; align-items: center; justify-content: center; font-size: 12px; font-weight: 700; letter-spacing: 1px">PDF</span>
    <span style="flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px"><b style="font-size: 15px">Carte-cadeau-${code}.pdf</b><span style="font-size: 13px; color: #76644F">Pièce jointe · format A4, prête à imprimer</span></span>
  </div>`;
}

function footerHtml(lignes: string[]) {
  return `
  <div style="margin: 26px 0 0; padding: 18px 24px 26px; border-top: 1px solid #DECBA9; display: flex; flex-direction: column; gap: 6px; font-size: 13px; line-height: 1.5; color: #76644F">
    ${lignes.map((l) => `<span>${l}</span>`).join("\n    ")}
    <span>Autour des Dunes · Hurghada, Égypte · <a href="https://www.autourdesduneshurghada.com/carte-cadeau/">Conditions de la carte cadeau</a> · <a href="https://www.instagram.com/${AGENCY_CONTACT.instagram}/">Instagram</a></span>
  </div>`;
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
  paiementMode: string;
  paypalOrderId: string;
  createdAt: string;
};

export function renderBuyerEmail(d: CarteCadeauEmailData): { subject: string; html: string } {
  const themeLabel = (THEME_CSS[d.theme] || THEME_CSS.nuit).label;
  const subject = `Votre carte cadeau pour ${d.destinataireNom} est prête`;

  const envoiBlock = d.envoiImmediat
    ? `
      <div style="margin: 22px 24px 0; background: #0B1E3A; color: #FFFFFF; border-radius: 22px; padding: 20px; display: flex; flex-direction: column; gap: 8px">
        <span style="font-size: 12px; font-weight: 700; letter-spacing: 2px; color: #F1D592">ENVOYÉE</span>
        <b style="font-family: 'Bricolage Grotesque', Helvetica, Arial, sans-serif; font-size: 22px; line-height: 1.15">${d.destinataireNom} l'a déjà reçue par e-mail.</b>
        <span style="font-size: 14px; line-height: 1.5; color: #CFD9EA">Avec votre petit mot, à l'adresse ${maskEmail(d.destinataireEmail)}.</span>
      </div>`
    : `
      <div style="margin: 22px 24px 0; background: #0B1E3A; color: #FFFFFF; border-radius: 22px; padding: 20px; display: flex; flex-direction: column; gap: 12px">
        <span style="font-size: 12px; font-weight: 700; letter-spacing: 2px; color: #F1D592">ENVOI PROGRAMMÉ</span>
        <b style="font-family: 'Bricolage Grotesque', Helvetica, Arial, sans-serif; font-size: 22px; line-height: 1.15">${d.destinataireNom} la recevra par e-mail le ${fmtDateFr(d.dateEnvoi)}.</b>
        <span style="font-size: 14px; line-height: 1.5; color: #CFD9EA">Avec votre petit mot, à l'adresse ${maskEmail(d.destinataireEmail)}. Vous pouvez changer la date ou l'envoyer tout de suite.</span>
        <div style="display: flex; gap: 8px; flex-wrap: wrap">
          <a href="${CRM_APP_URL}/api/cartes-cadeaux/envoyer-maintenant?code=${encodeURIComponent(d.code)}&token=${encodeURIComponent(d.token)}" style="flex: 1 1 160px; display: flex; align-items: center; justify-content: center; min-height: 46px; border-radius: 999px; background: #F1D592; color: #0B1E3A; font-weight: 700; text-decoration: none">Envoyer maintenant</a>
          <a href="${CRM_APP_URL}/api/cartes-cadeaux/changer-date?code=${encodeURIComponent(d.code)}&token=${encodeURIComponent(d.token)}" style="flex: 1 1 160px; display: flex; align-items: center; justify-content: center; min-height: 46px; border-radius: 999px; border: 1.5px solid rgba(241,213,146,0.7); color: #F1D592; font-weight: 700; text-decoration: none">Changer la date</a>
        </div>
      </div>`;

  const html = `
<div style="width: 100%; background: #E9E4DC; padding: 32px 0; box-sizing: border-box; font-family: 'DM Sans', Helvetica, Arial, sans-serif; color: #2E2620">
  <div style="max-width: 600px; margin: 0 auto; padding: 0 12px; box-sizing: border-box; display: flex; flex-direction: column; gap: 10px">
    <div style="background: #F3E8D6; border-radius: 26px; overflow: hidden; display: flex; flex-direction: column">
      <div style="padding: 28px 24px 0; display: flex; flex-direction: column; gap: 18px">
        <span style="font-size: 13px; font-weight: 700; letter-spacing: 4px; color: #8A5A34">AUTOUR DES DUNES</span>
        <div style="display: flex; flex-direction: column; gap: 8px">
          <span style="align-self: flex-start; background: #DDEBD3; color: #2F5E2C; border-radius: 999px; padding: 6px 14px; font-size: 13px; font-weight: 700">✓ Paiement confirmé · ${euros(d.montant)}</span>
          <h1 style="margin: 0; font-family: 'Bricolage Grotesque', Helvetica, Arial, sans-serif; font-weight: 800; font-size: 36px; line-height: 1.05; letter-spacing: -1px">Merci ${d.acheteurNom},<br>${d.destinataireNom} va adorer.</h1>
        </div>
        <div style="padding: 6px 0 2px">${cardVisualHtml(d.theme, d.destinataireNom, d.montant)}</div>
      </div>

      ${envoiBlock}

      <div style="margin: 24px 24px 0; display: flex; flex-direction: column; gap: 12px">
        ${pdfRowHtml(d.code)}
      </div>

      <div style="margin: 20px 24px 0; background: #FFFFFF; border-radius: 20px; padding: 18px 20px; display: flex; flex-direction: column; gap: 10px">
        <b style="font-size: 17px">Votre reçu</b>
        <div style="display: flex; justify-content: space-between; gap: 12px; font-size: 15px"><span>Carte cadeau « ${themeLabel} » pour ${d.destinataireNom}</span><b style="white-space: nowrap">${euros(d.montant)}</b></div>
        <div style="display: flex; justify-content: space-between; gap: 12px; font-size: 14px; color: #5A4A3C"><span>Code</span><span style="white-space: nowrap">${d.code}</span></div>
        <div style="display: flex; justify-content: space-between; gap: 12px; font-size: 14px; color: #5A4A3C"><span>Valable jusqu'au</span><span style="white-space: nowrap">${fmtDateFr(d.dateExpiration)}</span></div>
        <div style="display: flex; justify-content: space-between; gap: 12px; font-size: 14px; color: #5A4A3C; border-top: 1px solid #EADCC4; padding-top: 10px"><span>Payé via ${d.paiementMode} le ${fmtDateFr(d.createdAt)}</span><span style="white-space: nowrap">n° ${d.paypalOrderId || "--"}</span></div>
      </div>

      <div style="margin: 28px 24px 0; padding: 0 4px; display: flex; flex-direction: column; gap: 10px">
        <span style="font-size: 15px; line-height: 1.55">Une question sur votre carte ? Nous vous répondons sur WhatsApp au <b>${AGENCY_CONTACT.whatsapp}</b>, tous les jours de 9h30 à 21h.</span>
        <a href="https://www.autourdesduneshurghada.com/carte-cadeau/" style="align-self: flex-start; font-weight: 700; color: #3E2E22; text-decoration: underline">Offrir une autre carte</a>
      </div>
      ${footerHtml([`Carte valable 12 mois sur toutes nos activités et excursions, utilisable en plusieurs fois, non remboursable.`])}
    </div>
  </div>
</div>`;

  return { subject, html };
}

export function renderRecipientEmail(d: CarteCadeauEmailData): { subject: string; html: string } {
  const subject = `${d.destinataireNom}, ${d.acheteurNom} vous offre un cadeau 🎁`;
  const qrUrl = `${CRM_APP_URL}/api/cartes-cadeaux/qrcode?code=${encodeURIComponent(d.code)}`;

  const html = `
<div style="width: 100%; background: #E9E4DC; padding: 32px 0; box-sizing: border-box; font-family: 'DM Sans', Helvetica, Arial, sans-serif; color: #2E2620">
  <div style="max-width: 600px; margin: 0 auto; padding: 0 12px; box-sizing: border-box; display: flex; flex-direction: column; gap: 10px">
    <div style="background: #F3E8D6; border-radius: 26px; overflow: hidden; display: flex; flex-direction: column">
      <div style="padding: 28px 24px 0; display: flex; flex-direction: column; gap: 18px">
        <span style="font-size: 13px; font-weight: 700; letter-spacing: 4px; color: #8A5A34">AUTOUR DES DUNES</span>
        <div style="display: flex; flex-direction: column; gap: 6px">
          <span style="font-size: 16px; color: #76644F">${d.destinataireNom}, quelqu'un pense à vous…</span>
          <h1 style="margin: 0; font-family: 'Bricolage Grotesque', Helvetica, Arial, sans-serif; font-weight: 800; font-size: 36px; line-height: 1.05; letter-spacing: -1px">${d.acheteurNom} vous offre<br>un bout d'Égypte.</h1>
        </div>
        <div style="padding: 6px 0 2px">${cardVisualHtml(d.theme, d.destinataireNom, d.montant)}</div>
      </div>

      ${
        d.messagePersonnel
          ? `<div style="margin: 22px 24px 0; background: #FFFDF8; border-radius: 20px; padding: 20px 22px; box-shadow: 0 2px 10px rgba(62,46,34,0.06); display: flex; flex-direction: column; gap: 8px">
        <span style="font-size: 12px; font-weight: 700; letter-spacing: 2px; color: #8A5A34">LE PETIT MOT DE ${d.acheteurNom.toUpperCase()}</span>
        <p style="margin: 0; font-family: 'Great Vibes', cursive; font-size: 32px; line-height: 1.15; color: #3E2E22">${d.messagePersonnel}</p>
      </div>`
          : ""
      }

      <div style="margin: 20px 24px 0; display: flex; gap: 10px; align-items: stretch">
        <div style="flex: 1; min-width: 0; border: 2px dashed #B9965F; border-radius: 18px; padding: 14px 16px; background: #FFFFFF; display: flex; flex-direction: column; gap: 4px">
          <span style="font-size: 12px; font-weight: 700; letter-spacing: 2px; color: #8A5A34">VOTRE CODE CADEAU</span>
          <b style="font-family: 'Bricolage Grotesque', Helvetica, Arial, sans-serif; font-size: 26px; letter-spacing: 1px; white-space: nowrap">${d.code}</b>
          <span style="font-size: 13px; color: #5A4A3C">Solde ${euros(d.montant)} · valable jusqu'au ${fmtDateFr(d.dateExpiration)}</span>
        </div>
        <div style="width: 112px; flex-shrink: 0; border-radius: 18px; background: #FFFFFF; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; padding: 10px">
          <img src="${qrUrl}" width="64" height="64" alt="QR code de la carte" style="width: 64px; height: 64px; border-radius: 8px; display: block">
          <span style="font-size: 11px; color: #76644F">Scannez-moi</span>
        </div>
      </div>

      <div style="margin: 22px 24px 0; display: flex; flex-direction: column; gap: 10px">
        <a href="https://www.autourdesduneshurghada.com/catalogue/?carte=${encodeURIComponent(d.code)}" style="display: flex; align-items: center; justify-content: center; min-height: 56px; border-radius: 999px; background: #3E2E22; color: #F3E8D6; font-weight: 700; font-size: 16px; text-decoration: none">Choisir votre activité</a>
        ${pdfRowHtml(d.code)}
      </div>

      <div style="margin: 26px 24px 0; padding: 0 4px; display: flex; flex-direction: column; gap: 10px">
        <span style="font-size: 15px; line-height: 1.55">Choisissez votre activité, indiquez votre code au moment de réserver (ou envoyez-le-nous sur WhatsApp), et nous venons vous chercher à votre hôtel.</span>
        <span style="font-size: 15px; line-height: 1.55">Une question, une envie précise ? Une conseillère francophone vous aide à choisir, tous les jours de 9h30 à 21h.</span>
        <a href="https://wa.me/${AGENCY_CONTACT.whatsapp.replace("+", "")}" style="align-self: flex-start; font-weight: 700; color: #3E2E22; text-decoration: underline">WhatsApp ${AGENCY_CONTACT.whatsapp}</a>
      </div>
      ${footerHtml([
        `Carte cadeau n° ${d.code} offerte par ${d.acheteurNom} · ${euros(d.montant)} · valable jusqu'au ${fmtDateFr(d.dateExpiration)} sur toutes nos activités et excursions, utilisable en plusieurs fois.`,
      ])}
    </div>
  </div>
</div>`;

  return { subject, html };
}
