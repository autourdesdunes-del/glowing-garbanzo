import QRCode from "qrcode";

// Sert l'image du QR code affiché dans l'e-mail bénéficiaire — en image
// publique (pas en pièce jointe "cid"), car beaucoup de clients mail
// bloquent les images embarquées en data: URI reçues par e-mail.
export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code") || "";
  if (!code) {
    return new Response("Missing code", { status: 400 });
  }

  const target = `https://www.autourdesduneshurghada.com/catalogue/?carte=${encodeURIComponent(code)}`;
  const png = await QRCode.toBuffer(target, { width: 256, margin: 1 });

  return new Response(new Uint8Array(png), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
