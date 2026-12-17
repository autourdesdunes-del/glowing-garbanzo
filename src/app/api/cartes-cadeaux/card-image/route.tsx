import { ImageResponse } from "next/og";
import {
  bricolageGrotesqueBoldBuffer,
  dmSansBoldBuffer,
} from "@/lib/cartesCadeaux/fonts";

// Sert le visuel de la carte cadeau (banniere "Joyeux Noel") sous forme
// d'image PNG generee a la volee — meme logique que /qrcode : beaucoup de
// clients mail (Gmail, Outlook) n'appliquent pas position absolute/
// clip-path/aspect-ratio dans le HTML d'e-mail, donc le visuel codé en CSS
// ne s'affichait pas du tout. Remplace par une vraie image, avec le texte
// (nom, montant) toujours present dans le HTML en alternative — demande de
// Melanie, 2026-12-16.

export const runtime = "nodejs";

const THEME_BG: Record<string, { from: string; to: string }> = {
  nuit: { from: "#16294d", to: "#0d1f3d" },
  mer: { from: "#0F5C56", to: "#0a4440" },
  desert: { from: "#B5703A", to: "#8f5428" },
};

const W = 1200;
const H = 750;
const GROUND_H = 150;
const GROUND_Y = H - GROUND_H;

function pyramid(left: number, baseWidth: number, height: number, light: string, dark: string) {
  const w = baseWidth;
  const h = height;
  return (
    <svg
      key={left}
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      style={{ position: "absolute", left, top: GROUND_Y - h }}
    >
      <polygon points={`${w / 2},0 ${w / 2},${h} 0,${h}`} fill={light} />
      <polygon points={`${w / 2},0 ${w},${h} ${w / 2},${h}`} fill={dark} />
    </svg>
  );
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const theme = url.searchParams.get("theme") || "nuit";
  const nom = (url.searchParams.get("nom") || "...").slice(0, 60);
  const montant = Number(url.searchParams.get("montant")) || 0;
  const t = THEME_BG[theme] || THEME_BG.nuit;
  const hasPyramids = theme !== "mer";
  const moonLeft = theme === "nuit" ? 860 : 650;

  return new ImageResponse(
    (
      <div
        style={{
          width: W,
          height: H,
          display: "flex",
          position: "relative",
          background: `linear-gradient(180deg, ${t.from} 0%, ${t.to} 100%)`,
          borderRadius: 40,
          overflow: "hidden",
        }}
      >
        <div
          style={{
            position: "absolute",
            left: moonLeft,
            top: 70,
            width: 110,
            height: 110,
            borderRadius: "50%",
            background: "#F6E7B8",
            boxShadow: "0 0 90px 30px rgba(246,231,184,0.45)",
          }}
        />
        {hasPyramids && pyramid(170, 240, 190, "#D9B679", "#B5894A")}
        {hasPyramids && pyramid(370, 300, 260, "#E0C48B", "#BD9655")}
        {hasPyramids && pyramid(600, 190, 150, "#D2AD6E", "#A87D44")}
        <div
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: GROUND_Y,
            height: GROUND_H,
            background: "linear-gradient(180deg, #B88A52, #8A6236)",
          }}
        />
        <div
          style={{
            position: "absolute",
            top: 0,
            height: GROUND_Y,
            right: 110,
            width: 70,
            background: "linear-gradient(90deg, #B88A3E, #F1D592 45%, #C9963F)",
          }}
        />
        <div
          style={{
            position: "absolute",
            left: 1010,
            top: 50,
            width: 70,
            height: 70,
            borderRadius: "50%",
            border: "4px solid #C9973E",
          }}
        />
        <div
          style={{
            position: "absolute",
            top: 16,
            left: 16,
            right: 16,
            bottom: 16,
            border: "2px solid rgba(241,213,146,0.6)",
            borderRadius: 28,
          }}
        />
        <div style={{ position: "absolute", left: 84, top: 54, display: "flex", flexDirection: "column", gap: 6, color: "#fff" }}>
          <span style={{ fontSize: 22, fontWeight: 700, letterSpacing: 10, color: "#F1D592", fontFamily: "DM Sans" }}>
            AUTOUR DES DUNES
          </span>
          <span style={{ fontSize: 96, color: "#F1D592", fontFamily: "Bricolage Grotesque", fontWeight: 800, lineHeight: 1 }}>
            Joyeux Noël
          </span>
          <span style={{ fontSize: 24, fontWeight: 700, letterSpacing: 8, fontFamily: "DM Sans" }}>CARTE CADEAU</span>
        </div>
        <div style={{ position: "absolute", left: 84, bottom: 52, display: "flex", flexDirection: "column", color: "#fff" }}>
          <span style={{ fontSize: 22, letterSpacing: 5, fontWeight: 700, fontFamily: "DM Sans" }}>POUR</span>
          <span style={{ fontSize: 56, fontWeight: 800, fontFamily: "Bricolage Grotesque", maxWidth: 650, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {nom}
          </span>
        </div>
        <div style={{ position: "absolute", right: 230, bottom: 44, fontSize: 108, fontWeight: 800, color: "#fff", fontFamily: "Bricolage Grotesque" }}>
          {`${montant} €`}
        </div>
      </div>
    ),
    {
      width: W,
      height: H,
      fonts: [
        { name: "Bricolage Grotesque", data: bricolageGrotesqueBoldBuffer(), weight: 800, style: "normal" },
        { name: "DM Sans", data: dmSansBoldBuffer(), weight: 700, style: "normal" },
      ],
      headers: {
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    }
  );
}
