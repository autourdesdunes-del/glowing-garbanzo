import jsPDF from "jspdf";
import QRCode from "qrcode";
import {
  bricolageGrotesqueBoldBuffer,
  dmSansRegularBuffer,
  dmSansBoldBuffer,
  dmSansItalicBuffer,
} from "./fonts";

// Genere le PDF (A4) joint aux deux e-mails de carte cadeau (acheteur et
// beneficiaire) — cote serveur (webhook + cron), donc pas de DOM/canvas
// disponible : dessin vectoriel jsPDF pur, comme generateMonthlyReport.ts.
// Polices Bricolage Grotesque (titres) et DM Sans (texte courant) embarquees
// depuis fonts.ts (sous-ensembles Latin + accents francais) — remplace
// Helvetica standard, qui ne supportait pas les accents correctement et ne
// correspondait pas a la charte du site. Corrige aussi deux bugs trouves en
// testant le flux complet du 2026-12-16 : "emise le NaN/NaN/NaN" (date mal
// formatee) et le chevauchement du prenom avec les pyramides / de l'anneau
// du ruban avec la lune.

export type CarteCadeauPdfData = {
  code: string;
  montant: number;
  destinataireNom: string;
  acheteurNom: string;
  messagePersonnel: string;
  theme: string;
  dateExpiration: string | null;
  createdAt: string;
};

const THEMES: Record<string, { sky: [number, number, number]; ground: [number, number, number]; label: string }> = {
  nuit: { sky: [13, 20, 42], ground: [92, 42, 29], label: "Nuit à Gizeh" },
  mer: { sky: [10, 68, 64], ground: [10, 68, 64], label: "Mer Rouge" },
  desert: { sky: [143, 84, 40], ground: [107, 61, 28], label: "Désert doré" },
};

const SAND: [number, number, number] = [243, 232, 214];
const INK: [number, number, number] = [62, 46, 34];
const BROWN: [number, number, number] = [138, 90, 52];
const GOLD: [number, number, number] = [201, 151, 62];
const CREAM: [number, number, number] = [246, 236, 216];

function ensureFonts(doc: jsPDF) {
  // L'enregistrement des polices (addFileToVFS/addFont) est propre a CHAQUE
  // instance jsPDF, pas global — un cache "deja fait" au niveau du module
  // sautait l'enregistrement sur le deuxieme PDF genere (acheteur puis
  // beneficiaire, dans le meme appel webhook), qui retombait alors
  // silencieusement sur Times. Bug trouve en inspectant le PDF reçu le
  // 2026-12-16 (pdffonts : aucune police embarquee).
  const register = (buf: Buffer, vfsName: string, family: string, style: string) => {
    doc.addFileToVFS(vfsName, buf.toString("base64"));
    doc.addFont(vfsName, family, style);
  };
  register(bricolageGrotesqueBoldBuffer(), "BricolageGrotesque-Bold.ttf", "BricolageGrotesque", "bold");
  register(dmSansRegularBuffer(), "DMSans-Regular.ttf", "DMSans", "normal");
  register(dmSansBoldBuffer(), "DMSans-Bold.ttf", "DMSans", "bold");
  register(dmSansItalicBuffer(), "DMSans-Italic.ttf", "DMSans", "italic");
}

function pad2(n: number) {
  return (n < 10 ? "0" : "") + n;
}
function fmtDateFr(dateStr: string | null) {
  if (!dateStr) return "--";
  // dateExpiration est "YYYY-MM-DD" (a besoin du suffixe pour eviter un
  // decalage UTC d'un jour) ; createdAt vient de Supabase en timestamp
  // complet et le contient deja — concatener aveuglement produisait
  // "NaN/NaN/NaN" (bug trouve en testant le flux complet du 2026-12-16).
  const d = new Date(dateStr.includes("T") ? dateStr : dateStr + "T00:00:00");
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`;
}
function euros(n: number) {
  return `${n} EUR`.replace("EUR", "€");
}

function wrapAndDraw(doc: jsPDF, text: string, x: number, y: number, maxWidth: number, lineHeight: number) {
  const lines = doc.splitTextToSize(text, maxWidth) as string[];
  doc.text(lines, x, y);
  return y + lines.length * lineHeight;
}

function drawPyramid(doc: jsPDF, apexX: number, apexY: number, baseY: number, halfW: number, light: [number, number, number], dark: [number, number, number]) {
  doc.setFillColor(light[0], light[1], light[2]);
  doc.triangle(apexX, apexY, apexX - halfW, baseY, apexX, baseY, "F");
  doc.setFillColor(dark[0], dark[1], dark[2]);
  doc.triangle(apexX, apexY, apexX, baseY, apexX + halfW, baseY, "F");
}

export async function buildCarteCadeauPdfBuffer(data: CarteCadeauPdfData): Promise<Buffer> {
  const theme = THEMES[data.theme] || THEMES.nuit;
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
  ensureFonts(doc);
  const W = 210;
  const bannerH = 150;
  // Bande "sol" agrandie (30mm au lieu de 22) pour que le prenom et le
  // montant ne chevauchent plus les pyramides, qui s'arretent desormais
  // net au sommet de cette bande.
  const groundH = 30;
  const groundY = bannerH - groundH;

  // --- Banniere (visuel de la carte) ---
  doc.setFillColor(theme.sky[0], theme.sky[1], theme.sky[2]);
  doc.rect(0, 0, W, bannerH, "F");
  doc.setFillColor(theme.ground[0], theme.ground[1], theme.ground[2]);
  doc.rect(0, groundY, W, groundH, "F");

  if (data.theme === "nuit") {
    // Lune decalee vers la gauche (x=150 au lieu de 172) pour ne plus
    // toucher l'anneau decoratif du ruban dore (centre a x=187, r=7).
    doc.setFillColor(CREAM[0], CREAM[1], CREAM[2]);
    doc.circle(150, 26, 9, "F");
  } else {
    doc.setFillColor(CREAM[0], CREAM[1], CREAM[2]);
    doc.circle(130, 24, 11, "F");
  }

  if (data.theme !== "mer") {
    drawPyramid(doc, 46, 92, groundY, 30, [217, 182, 121], [181, 137, 74]);
    drawPyramid(doc, 76, 76, groundY, 36, [224, 196, 139], [189, 150, 85]);
    drawPyramid(doc, 108, 104, groundY, 24, [210, 173, 110], [168, 125, 68]);
  }

  // Ruban dore — s'arrete net au sommet de la bande "sol" (ne descend plus
  // jusqu'au prix, qui est maintenant dans cette bande).
  doc.setFillColor(GOLD[0], GOLD[1], GOLD[2]);
  doc.rect(182, 6, 10, groundY - 6, "F");
  doc.setDrawColor(GOLD[0], GOLD[1], GOLD[2]);
  doc.setLineWidth(1.2);
  doc.circle(187, 22, 7, "S");

  doc.setTextColor(255, 255, 255);
  doc.setFont("DMSans", "bold");
  doc.setFontSize(9);
  doc.text("A U T O U R   D E S   D U N E S", 16, 22);

  doc.setTextColor(CREAM[0], CREAM[1], CREAM[2]);
  doc.setFont("BricolageGrotesque", "bold");
  doc.setFontSize(34);
  doc.text("Joyeux Noël", 16, 46);

  doc.setFont("DMSans", "bold");
  doc.setFontSize(13);
  doc.text("CARTE CADEAU", 16, 56);

  // --- POUR / nom / montant : places dans la bande "sol", sous les
  // pyramides, qui s'arretent desormais a groundY — plus de chevauchement.
  doc.setTextColor(255, 255, 255);
  doc.setFont("DMSans", "bold");
  doc.setFontSize(9);
  doc.text("POUR", 16, groundY + 10);
  doc.setFont("BricolageGrotesque", "bold");
  doc.setFontSize(22);
  doc.text(data.destinataireNom || "...", 16, groundY + 22);

  const amountText = euros(data.montant);
  doc.setFont("BricolageGrotesque", "bold");
  doc.setFontSize(28);
  const amtW = doc.getTextWidth(amountText);
  doc.text(amountText, 178 - amtW, groundY + 22);

  // --- Bas de page (sable) ---
  doc.setFillColor(SAND[0], SAND[1], SAND[2]);
  doc.rect(0, bannerH, W, 297 - bannerH, "F");

  doc.setTextColor(INK[0], INK[1], INK[2]);
  doc.setFont("DMSans", "italic");
  doc.setFontSize(13);
  const msgY = wrapAndDraw(doc, data.messagePersonnel || "", 16, bannerH + 16, 118, 6);
  doc.setFont("DMSans", "normal");
  doc.setFontSize(10);
  doc.setTextColor(BROWN[0], BROWN[1], BROWN[2]);
  doc.text(`— avec toute l'affection de ${data.acheteurNom || "..."}`, 16, msgY + 6);

  // QR + code
  const qrDataUrl = await QRCode.toDataURL(`https://www.autourdesduneshurghada.com/catalogue/?carte=${encodeURIComponent(data.code)}`, {
    width: 240,
    margin: 1,
  });
  const qrBoxX = 142;
  const qrBoxY = bannerH + 10;
  doc.setDrawColor(GOLD[0], GOLD[1], GOLD[2]);
  doc.setLineWidth(0.6);
  doc.roundedRect(qrBoxX, qrBoxY, 52, 58, 3, 3, "S");
  doc.addImage(qrDataUrl, "PNG", qrBoxX + 10, qrBoxY + 6, 32, 32);
  doc.setFont("DMSans", "bold");
  doc.setFontSize(8);
  doc.setTextColor(BROWN[0], BROWN[1], BROWN[2]);
  doc.text("CODE CADEAU", qrBoxX + 26, qrBoxY + 42, { align: "center" });
  doc.setFontSize(12);
  doc.setTextColor(INK[0], INK[1], INK[2]);
  doc.text(data.code, qrBoxX + 26, qrBoxY + 49, { align: "center" });
  doc.setFont("DMSans", "normal");
  doc.setFontSize(8);
  doc.setTextColor(BROWN[0], BROWN[1], BROWN[2]);
  doc.text(`Valable jusqu'au ${fmtDateFr(data.dateExpiration)}`, qrBoxX + 26, qrBoxY + 55, { align: "center" });

  const dividerY = Math.max(msgY + 20, qrBoxY + 66);
  doc.setDrawColor(GOLD[0], GOLD[1], GOLD[2]);
  doc.setLineWidth(0.3);
  doc.line(16, dividerY, 194, dividerY);

  const stepsY = dividerY + 10;
  doc.setFont("DMSans", "bold");
  doc.setFontSize(13);
  doc.setTextColor(INK[0], INK[1], INK[2]);
  doc.text("Comment l'utiliser ?", 16, stepsY);
  const steps = [
    "Choisissez votre activité ou votre excursion sur autourdesduneshurghada.com.",
    "Utilisez votre code au moment de réserver (ou envoyez-le-nous sur WhatsApp).",
    "Nous venons vous chercher à votre hôtel. Profitez-en !",
  ];
  let sy = stepsY + 8;
  doc.setFontSize(9);
  for (let i = 0; i < steps.length; i++) {
    doc.setFillColor(INK[0], INK[1], INK[2]);
    doc.circle(18, sy - 1.5, 3, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("DMSans", "bold");
    doc.setFontSize(7);
    doc.text(String(i + 1), 18, sy, { align: "center" });
    doc.setTextColor(INK[0], INK[1], INK[2]);
    doc.setFont("DMSans", "normal");
    doc.setFontSize(9);
    sy = wrapAndDraw(doc, steps[i], 24, sy, 96, 4.6) + 4;
  }

  doc.setFont("DMSans", "bold");
  doc.setFontSize(13);
  doc.text("Des idées ?", 128, stepsY);
  doc.setFont("DMSans", "normal");
  doc.setFontSize(9);
  const ideasY = wrapAndDraw(
    doc,
    "Une journée à Louxor, les dauphins, Orange Bay, une plongée découverte... plus de 90 activités et excursions.",
    128,
    stepsY + 8,
    66,
    4.6
  );
  doc.setFont("DMSans", "bold");
  doc.text("WhatsApp +20 155 622 1115", 128, ideasY + 4);
  doc.text("Instagram @autourdesduneshurghada", 128, ideasY + 10);

  doc.setFont("DMSans", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(BROWN[0], BROWN[1], BROWN[2]);
  const footerText = `Carte cadeau n° ${data.code} · émise le ${fmtDateFr(data.createdAt)} · valable sur toutes les activités et excursions Autour des Dunes · non remboursable.`;
  doc.text(footerText, 16, 288);

  return Buffer.from(doc.output("arraybuffer"));
}
