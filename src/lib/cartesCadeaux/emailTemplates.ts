import { AGENCY_CONTACT, CRM_APP_URL } from "@/lib/constants";

// Les deux e-mails de carte cadeau (acheteur + beneficiaire), adaptes des
// maquettes validees (artboards EmailCadeauOffert / EmailCadeauRecu) —
// demande de Melanie, 2026-12-09. Memes couleurs/structure que la
// maquette ; simplifications : pas de vraies photos d'activites (aucun
// pipeline d'images disponible cote email), un seul visuel de banniere
// (les couleurs changent selon le theme, le decor pyramides/lune reste le
// meme pour les 3 themes).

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

function cardVisualHtml(theme: string, destinataireNom: string, montant: number) {
  const t = THEME_CSS[theme] || THEME_CSS.nuit;
  return `
  <div role="img" aria-label="Carte cadeau Autour des Dunes, ${montant} €, pour ${destinataireNom}" style="position: relative; width: 100%; aspect-ratio: 1.6; border-radius: 20px; overflow: hidden; background: linear-gradient(180deg, ${t.skyFrom} 0%, ${t.skyTo} 100%); box-shadow: 0 18px 40px rgba(8,22,44,0.35)">
    <span style="position: absolute; left: 55%; top: 34%; width: 8%; aspect-ratio: 1; border-radius: 50%; background: #F6E7B8; box-shadow: 0 0 30px 8px rgba(246,231,184,0.45)"></span>
    <span style="position: absolute; left: 2%; bottom: 13%; width: 50%; aspect-ratio: 1.6; clip-path: polygon(50% 0, 100% 100%, 0 100%); background: linear-gradient(110deg, #E2B978 0 50%, #A97C45 50% 100%)"></span>
    <span style="position: absolute; left: 36%; bottom: 13%; width: 36%; aspect-ratio: 1.6; clip-path: polygon(50% 0, 100% 100%, 0 100%); background: linear-gradient(110deg, #D7AC6A 0 50%, #9A6F3B 50% 100%)"></span>
    <span style="position: absolute; left: 64%; bottom: 13%; width: 21%; aspect-ratio: 1.6; clip-path: polygon(50% 0, 100% 100%, 0 100%); background: linear-gradient(110deg, #E2B978 0 50%, #A97C45 50% 100%)"></span>
    <span style="position: absolute; left: 0; right: 0; bottom: 0; height: 14%; background: linear-gradient(180deg, #B88A52, #8A6236)"></span>
    <span style="position: absolute; top: 0; bottom: 0; right: 9%; width: 6%; background: linear-gradient(90deg, #B88A3E, #F1D592 45%, #C9963F)"></span>
    <span style="position: absolute; inset: 12px; border: 1.5px solid rgba(241,213,146,0.6); border-radius: 14px"></span>
    <div style="position: absolute; left: 7%; top: 9%; display: flex; flex-direction: column; gap: 2px; color: #FFFFFF">
      <span style="font-size: 9px; font-weight: 700; letter-spacing: 4px; color: #F1D592">AUTOUR DES DUNES</span>
      <span style="font-family: 'Great Vibes', cursive; font-size: 45px; line-height: 1; color: #F1D592">Joyeux Noël</span>
      <span style="font-size: 10px; font-weight: 700; letter-spacing: 4px">CARTE CADEAU</span>
    </div>
    <div style="position: absolute; left: 7%; bottom: 7%; color: #FFFFFF; display: flex; flex-direction: column; text-shadow: 0 2px 8px rgba(0,0,0,0.5)">
      <span style="font-size: 9px; letter-spacing: 2px; font-weight: 700">POUR</span>
      <b style="font-family: 'Bricolage Grotesque', Helvetica, Arial, sans-serif; font-size: 23px; line-height: 1">${destinataireNom}</b>
    </div>
    <div style="position: absolute; right: 19%; bottom: 6%; color: #FFFFFF; font-family: 'Bricolage Grotesque', Helvetica, Arial, sans-serif; font-weight: 800; font-size: 44px; line-height: 1; text-shadow: 0 3px 12px rgba(0,0,0,0.5)">${euros(montant)}</div>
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
  const subject = `Ta carte cadeau pour ${d.destinataireNom} est prête`;

  const envoiBlock = d.envoiImmediat
    ? `
      <div style="margin: 24px 24px 0; background: #0B1E3A; color: #FFFFFF; border-radius: 22px; padding: 20px; display: flex; flex-direction: column; gap: 8px">
        <span style="font-size: 12px; font-weight: 700; letter-spacing: 2px; color: #F1D592">ENVOYÉE</span>
        <b style="font-family: 'Bricolage Grotesque', Helvetica, Arial, sans-serif; font-size: 22px; line-height: 1.15">${d.destinataireNom} l'a déjà reçue par e-mail.</b>
        <span style="font-size: 14px; line-height: 1.5; color: #CFD9EA">Avec ton petit mot, à l'adresse ${maskEmail(d.destinataireEmail)}.</span>
      </div>`
    : `
      <div style="margin: 24px 24px 0; background: #0B1E3A; color: #FFFFFF; border-radius: 22px; padding: 20px; display: flex; flex-direction: column; gap: 12px">
        <span style="font-size: 12px; font-weight: 700; letter-spacing: 2px; color: #F1D592">ENVOI PROGRAMMÉ</span>
        <b style="font-family: 'Bricolage Grotesque', Helvetica, Arial, sans-serif; font-size: 22px; line-height: 1.15">${d.destinataireNom} la recevra par e-mail le ${fmtDateFr(d.dateEnvoi)}.</b>
        <span style="font-size: 14px; line-height: 1.5; color: #CFD9EA">Avec ton petit mot, à l'adresse ${maskEmail(d.destinataireEmail)}. Tu peux changer la date ou l'envoyer tout de suite.</span>
        <div style="display: flex; gap: 8px; flex-wrap: wrap">
          <a href="${CRM_APP_URL}/api/cartes-cadeaux/envoyer-maintenant?code=${encodeURIComponent(d.code)}&token=${encodeURIComponent(d.token)}" style="flex: 1 1 160px; display: flex; align-items: center; justify-content: center; min-height: 46px; border-radius: 999px; background: #F1D592; color: #0B1E3A; font-weight: 700; text-decoration: none">Envoyer maintenant</a>
          <a href="${CRM_APP_URL}/api/cartes-cadeaux/changer-date?code=${encodeURIComponent(d.code)}&token=${encodeURIComponent(d.token)}" style="flex: 1 1 160px; display: flex; align-items: center; justify-content: center; min-height: 46px; border-radius: 999px; border: 1.5px solid rgba(241,213,146,0.7); color: #F1D592; font-weight: 700; text-decoration: none">Changer la date</a>
        </div>
      </div>`;

  const html = `
<div style="width: 100%; background: #E9E4DC; padding: 24px 0; box-sizing: border-box; font-family: 'DM Sans', Helvetica, Arial, sans-serif; color: #2E2620">
  <div style="max-width: 600px; margin: 0 auto; padding: 0 12px; box-sizing: border-box; display: flex; flex-direction: column; gap: 10px">
    <div style="background: #F3E8D6; border-radius: 26px; overflow: hidden; display: flex; flex-direction: column">
      <div style="padding: 26px 24px 0; display: flex; flex-direction: column; gap: 16px">
        <span style="font-size: 13px; font-weight: 700; letter-spacing: 4px; color: #8A5A34">AUTOUR DES DUNES</span>
        <div style="display: flex; flex-direction: column; gap: 8px">
          <span style="align-self: flex-start; background: #DDEBD3; color: #2F5E2C; border-radius: 999px; padding: 6px 14px; font-size: 13px; font-weight: 700">✓ Paiement confirmé · ${euros(d.montant)}</span>
          <h1 style="margin: 0; font-family: 'Bricolage Grotesque', Helvetica, Arial, sans-serif; font-weight: 800; font-size: 40px; line-height: 0.98; letter-spacing: -1px">Merci ${d.acheteurNom},<br>${d.destinataireNom} va adorer.</h1>
          <p style="margin: 0; font-size: 16px; line-height: 1.55; color: #3E2E22">Ta carte cadeau est prête. Elle est en pièce jointe de cet e-mail, en PDF à imprimer ou à transférer.</p>
        </div>
        <div style="padding: 4px 18px 0">${cardVisualHtml(d.theme, d.destinataireNom, d.montant)}</div>
        <div style="display: flex; align-items: center; gap: 12px; background: #FFFFFF; border: 1.5px solid #DECBA9; border-radius: 16px; padding: 12px 14px">
          <span style="width: 44px; height: 52px; flex-shrink: 0; border-radius: 8px; background: #B4412F; color: #FFFFFF; display: flex; align-items: center; justify-content: center; font-size: 12px; font-weight: 700; letter-spacing: 1px">PDF</span>
          <span style="flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px"><b style="font-size: 15px">Carte-cadeau-${d.code}.pdf</b><span style="font-size: 13px; color: #76644F">Pièce jointe · format A4, prête à imprimer</span></span>
        </div>
      </div>

      ${envoiBlock}

      <div style="padding: 28px 24px 0; display: flex; flex-direction: column; gap: 12px">
        <h2 style="margin: 0; font-family: 'Bricolage Grotesque', Helvetica, Arial, sans-serif; font-weight: 800; font-size: 26px">Tu préfères l'offrir toi-même ?</h2>
        <div style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px">
          <div style="background: #FFFFFF; border-radius: 16px; padding: 14px 12px; display: flex; flex-direction: column; gap: 4px"><b style="font-size: 15px">Sous le sapin</b><span style="font-size: 13px; line-height: 1.4; color: #5A4A3C">Imprime le PDF, glisse-le dans une enveloppe.</span></div>
          <div style="background: #FFFFFF; border-radius: 16px; padding: 14px 12px; display: flex; flex-direction: column; gap: 4px"><b style="font-size: 15px">Sur WhatsApp</b><span style="font-size: 13px; line-height: 1.4; color: #5A4A3C">Transfère le PDF avec un mot à toi.</span></div>
          <div style="background: #FFFFFF; border-radius: 16px; padding: 14px 12px; display: flex; flex-direction: column; gap: 4px"><b style="font-size: 15px">En main propre</b><span style="font-size: 13px; line-height: 1.4; color: #5A4A3C">Le code suffit, même sans la carte.</span></div>
        </div>
      </div>

      <div style="margin: 24px 24px 0; background: #FFFFFF; border-radius: 20px; padding: 18px 20px; display: flex; flex-direction: column; gap: 10px">
        <b style="font-size: 17px">Ton reçu</b>
        <div style="display: flex; justify-content: space-between; gap: 12px; font-size: 15px"><span>Carte cadeau « ${themeLabel} » pour ${d.destinataireNom}</span><b style="white-space: nowrap">${euros(d.montant)}</b></div>
        <div style="display: flex; justify-content: space-between; gap: 12px; font-size: 14px; color: #5A4A3C"><span>Code</span><span style="white-space: nowrap">${d.code}</span></div>
        <div style="display: flex; justify-content: space-between; gap: 12px; font-size: 14px; color: #5A4A3C"><span>Valable jusqu'au</span><span style="white-space: nowrap">${fmtDateFr(d.dateExpiration)}</span></div>
        <div style="display: flex; justify-content: space-between; gap: 12px; font-size: 14px; color: #5A4A3C; border-top: 1px solid #EADCC4; padding-top: 10px"><span>Payé via ${d.paiementMode} le ${fmtDateFr(d.createdAt)}</span><span style="white-space: nowrap">n° ${d.paypalOrderId || "--"}</span></div>
      </div>

      <div style="margin: 20px 24px 0; border: 1.5px dashed #8A5A34; border-radius: 20px; padding: 18px 20px; display: flex; flex-direction: column; gap: 10px">
        <b style="font-size: 17px">Encore quelqu'un sur ta liste ?</b>
        <span style="font-size: 15px; line-height: 1.5; color: #3E2E22">Une carte se commande en deux minutes et arrive aussitôt.</span>
        <a href="https://www.autourdesduneshurghada.com/carte-cadeau/" style="display: flex; align-items: center; justify-content: center; min-height: 50px; border-radius: 999px; background: #3E2E22; color: #F3E8D6; font-weight: 700; text-decoration: none">Offrir une autre carte</a>
      </div>

      <div style="margin: 24px 24px 0; padding: 0 4px; display: flex; flex-direction: column; gap: 8px">
        <span style="font-size: 15px; line-height: 1.55">Une question sur ta carte ? On te répond sur WhatsApp au <b>${AGENCY_CONTACT.whatsapp}</b>, tous les jours de 9h30 à 21h.</span>
        <span style="font-size: 15px"><b>Mélanie &amp; Hossam</b> <span style="color: #76644F">· Autour des Dunes</span></span>
      </div>
      ${footerHtml([
        `Carte valable 12 mois sur toutes nos activités et excursions, utilisable en plusieurs fois, non remboursable.`,
      ])}
    </div>
  </div>
</div>`;

  return { subject, html };
}

export function renderRecipientEmail(d: CarteCadeauEmailData): { subject: string; html: string } {
  const subject = `${d.destinataireNom}, ${d.acheteurNom} t'offre un cadeau`;
  const qrUrl = `${CRM_APP_URL}/api/cartes-cadeaux/qrcode?code=${encodeURIComponent(d.code)}`;

  const html = `
<div style="width: 100%; background: #E9E4DC; padding: 24px 0; box-sizing: border-box; font-family: 'DM Sans', Helvetica, Arial, sans-serif; color: #2E2620">
  <div style="max-width: 600px; margin: 0 auto; padding: 0 12px; box-sizing: border-box; display: flex; flex-direction: column; gap: 10px">
    <div style="background: #F3E8D6; border-radius: 26px; overflow: hidden; display: flex; flex-direction: column">
      <div style="position: relative; padding: 26px 24px 34px; background: radial-gradient(120% 80% at 50% 0%, #1D3D6B 0%, #0B1E3A 70%); color: #FFFFFF; display: flex; flex-direction: column; gap: 18px">
        <span style="font-size: 13px; font-weight: 700; letter-spacing: 4px; color: #F1D592">AUTOUR DES DUNES</span>
        <div style="display: flex; flex-direction: column; gap: 6px">
          <span style="font-size: 16px; color: #CFD9EA">${d.destinataireNom}, quelqu'un pense à toi…</span>
          <h1 style="margin: 0; font-family: 'Bricolage Grotesque', Helvetica, Arial, sans-serif; font-weight: 800; font-size: 40px; line-height: 0.98; letter-spacing: -1px">${d.acheteurNom} t'offre<br>un bout d'Égypte.</h1>
        </div>
        ${cardVisualHtml(d.theme, d.destinataireNom, d.montant)}
      </div>

      ${
        d.messagePersonnel
          ? `<div style="margin: -14px 24px 0; position: relative; background: #FFFDF8; border-radius: 20px; padding: 20px 22px; box-shadow: 0 8px 24px rgba(62,46,34,0.12); display: flex; flex-direction: column; gap: 8px">
        <span style="font-size: 12px; font-weight: 700; letter-spacing: 2px; color: #8A5A34">LE PETIT MOT DE ${d.acheteurNom.toUpperCase()}</span>
        <p style="margin: 0; font-family: 'Great Vibes', cursive; font-size: 32px; line-height: 1.15; color: #3E2E22">${d.messagePersonnel}</p>
      </div>`
          : ""
      }

      <div style="margin: 22px 24px 0; display: flex; gap: 10px; align-items: stretch">
        <div style="flex: 1; min-width: 0; border: 2px dashed #B9965F; border-radius: 18px; padding: 14px 16px; background: #FFFFFF; display: flex; flex-direction: column; gap: 4px">
          <span style="font-size: 12px; font-weight: 700; letter-spacing: 2px; color: #8A5A34">TON CODE CADEAU</span>
          <b style="font-family: 'Bricolage Grotesque', Helvetica, Arial, sans-serif; font-size: 26px; letter-spacing: 1px; white-space: nowrap">${d.code}</b>
          <span style="font-size: 13px; color: #5A4A3C">Solde ${euros(d.montant)} · valable jusqu'au ${fmtDateFr(d.dateExpiration)}</span>
        </div>
        <div style="width: 112px; flex-shrink: 0; border-radius: 18px; background: #FFFFFF; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; padding: 10px">
          <img src="${qrUrl}" width="64" height="64" alt="QR code de la carte" style="width: 64px; height: 64px; border-radius: 8px; display: block">
          <span style="font-size: 11px; color: #76644F">Scanne-moi</span>
        </div>
      </div>

      <div style="padding: 14px 24px 0; display: flex; flex-direction: column; gap: 10px">
        <a href="https://www.autourdesduneshurghada.com/catalogue/?carte=${encodeURIComponent(d.code)}" style="display: flex; align-items: center; justify-content: center; min-height: 56px; border-radius: 999px; background: #3E2E22; color: #F3E8D6; font-weight: 700; font-size: 16px; text-decoration: none">Choisir mon activité</a>
        <div style="display: flex; align-items: center; gap: 12px; background: #FFFFFF; border: 1.5px solid #DECBA9; border-radius: 16px; padding: 12px 14px">
          <span style="width: 44px; height: 52px; flex-shrink: 0; border-radius: 8px; background: #B4412F; color: #FFFFFF; display: flex; align-items: center; justify-content: center; font-size: 12px; font-weight: 700; letter-spacing: 1px">PDF</span>
          <span style="flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px"><b style="font-size: 15px">Carte-cadeau-${d.code}.pdf</b><span style="font-size: 13px; color: #76644F">Pièce jointe · format A4, prête à imprimer</span></span>
        </div>
      </div>

      <div style="padding: 30px 24px 0; display: flex; flex-direction: column; gap: 12px">
        <h2 style="margin: 0; font-family: 'Bricolage Grotesque', Helvetica, Arial, sans-serif; font-weight: 800; font-size: 26px">Comment l'utiliser ?</h2>
        <div style="display: flex; gap: 12px; align-items: flex-start"><span style="width: 30px; height: 30px; flex-shrink: 0; border-radius: 50%; background: #3E2E22; color: #F3E8D6; display: flex; align-items: center; justify-content: center; font-weight: 700; font-size: 15px">1</span><span style="font-size: 15px; line-height: 1.5; padding-top: 4px">Choisis ton activité ou ton excursion, à Hurghada ou ailleurs en Égypte.</span></div>
        <div style="display: flex; gap: 12px; align-items: flex-start"><span style="width: 30px; height: 30px; flex-shrink: 0; border-radius: 50%; background: #3E2E22; color: #F3E8D6; display: flex; align-items: center; justify-content: center; font-weight: 700; font-size: 15px">2</span><span style="font-size: 15px; line-height: 1.5; padding-top: 4px">Utilise ton code au moment de réserver (ou envoie-le-nous sur WhatsApp).</span></div>
        <div style="display: flex; gap: 12px; align-items: flex-start"><span style="width: 30px; height: 30px; flex-shrink: 0; border-radius: 50%; background: #3E2E22; color: #F3E8D6; display: flex; align-items: center; justify-content: center; font-weight: 700; font-size: 15px">3</span><span style="font-size: 15px; line-height: 1.5; padding-top: 4px">On vient te chercher à ton hôtel. S'il reste du solde, il est gardé pour une autre sortie.</span></div>
      </div>

      <div style="margin: 30px 16px 0; background: #0D4651; color: #FFFFFF; border-radius: 22px; padding: 20px; display: flex; flex-direction: column; gap: 10px">
        <span style="font-size: 12px; font-weight: 700; letter-spacing: 2px; color: #E8D5B5">EN PANNE D'IDÉES ?</span>
        <b style="font-family: 'Bricolage Grotesque', Helvetica, Arial, sans-serif; font-size: 22px; line-height: 1.1">Nos sorties préférées</b>
        <span style="font-size: 14px; line-height: 1.5; color: #CFE3E5">Louxor, les dauphins, Orange Bay, la plongée découverte… plus de 90 activités et excursions t'attendent.</span>
        <a href="https://www.autourdesduneshurghada.com/catalogue/" style="display: flex; align-items: center; justify-content: center; min-height: 48px; border-radius: 999px; background: #E2CDA8; color: #0D2E35; font-weight: 700; text-decoration: none">Voir toutes les activités</a>
      </div>

      <div style="margin: 26px 24px 0; display: flex; flex-direction: column; gap: 10px">
        <span style="font-size: 15px; line-height: 1.55">Une question, une envie précise ? Écris-nous, une conseillère francophone t'aide à choisir, tous les jours de 9h30 à 21h.</span>
        <a href="https://wa.me/${AGENCY_CONTACT.whatsapp.replace("+", "")}" style="display: flex; align-items: center; justify-content: center; min-height: 50px; border-radius: 999px; border: 1.5px solid #3E2E22; color: #3E2E22; font-weight: 700; text-decoration: none">WhatsApp ${AGENCY_CONTACT.whatsapp}</a>
      </div>
      ${footerHtml([
        `Carte cadeau n° ${d.code} offerte par ${d.acheteurNom} · ${euros(d.montant)} · valable jusqu'au ${fmtDateFr(d.dateExpiration)} sur toutes nos activités et excursions, utilisable en plusieurs fois.`,
      ])}
    </div>
  </div>
</div>`;

  return { subject, html };
}
