import type { PetTag } from "./types";

const ORANGE = "#fd6f00";
const DARK = "#181818";
const CARD = "#222222";
const LIGHT = "#ffffff";
const MUTED = "#b8b8b8";

const FONT_HEADING =
  '"Poppins", "Plus Jakarta Sans", "Noto Sans Georgian", sans-serif';
const FONT_SANS = '"Plus Jakarta Sans", "Noto Sans Georgian", sans-serif';

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(x, y, w, h, r);
    return;
  }
  const radius = Math.min(r, w / 2, h / 2);
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export async function downloadCollarTagPng(
  tag: PetTag,
  qrSvgElement: SVGSVGElement | null,
): Promise<void> {
  await document.fonts?.ready?.catch(() => undefined);

  const width = 960;
  const height = 1320;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("USER:QR ბარათის სურათის შექმნა ვერ მოხერხდა.");

  // Dark studio card backdrop
  ctx.fillStyle = DARK;
  ctx.fillRect(0, 0, width, height);

  // Subtle top orange bar
  ctx.fillStyle = ORANGE;
  ctx.fillRect(0, 0, width, 16);

  // Outer frame
  ctx.fillStyle = CARD;
  roundRect(ctx, 48, 48, width - 96, height - 96, 28);
  ctx.fill();
  ctx.strokeStyle = tag.lost_mode ? "#ef4444" : "#383838";
  ctx.lineWidth = tag.lost_mode ? 4 : 2;
  ctx.stroke();

  // Header status label
  ctx.fillStyle = tag.lost_mode ? "#ef4444" : ORANGE;
  roundRect(ctx, width / 2 - 210, 86, 420, 54, 12);
  ctx.fill();
  ctx.fillStyle = LIGHT;
  ctx.font = `800 22px ${FONT_HEADING}`;
  ctx.textAlign = "center";
  ctx.fillText(
    tag.lost_mode ? "SOS · დაკარგული ცხოველი" : "PETLOG · დამცავი QR საყელო",
    width / 2,
    121,
  );

  // Pet circular photo if available
  const photoImg = tag.photo_data_url
    ? await loadImage(tag.photo_data_url)
    : null;
  const cx = width / 2;
  const cy = 265;
  const radius = 92;

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius + 5, 0, Math.PI * 2);
  ctx.fillStyle = ORANGE;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.clip();
  if (photoImg) {
    const scale = Math.max(
      (radius * 2) / photoImg.width,
      (radius * 2) / photoImg.height,
    );
    const dw = photoImg.width * scale;
    const dh = photoImg.height * scale;
    ctx.drawImage(photoImg, cx - dw / 2, cy - dh / 2, dw, dh);
  } else {
    ctx.fillStyle = "#333333";
    ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
    ctx.fillStyle = ORANGE;
    ctx.font = `800 68px ${FONT_HEADING}`;
    ctx.textAlign = "center";
    ctx.fillText(tag.pet_name.slice(0, 1).toUpperCase(), cx, cy + 22);
  }
  ctx.restore();

  // Pet name & breed
  ctx.textAlign = "center";
  ctx.fillStyle = LIGHT;
  ctx.font = `800 52px ${FONT_HEADING}`;
  ctx.fillText(tag.pet_name, width / 2, 424);

  ctx.fillStyle = MUTED;
  ctx.font = `600 24px ${FONT_SANS}`;
  ctx.fillText(
    `${tag.breed} · ${tag.species === "dog" ? "ძაღლი" : "კატა"}`,
    width / 2,
    466,
  );

  // White QR container
  const qrSize = 420;
  const qrBox = 468;
  const qrX = (width - qrBox) / 2;
  const qrY = 508;
  ctx.fillStyle = LIGHT;
  roundRect(ctx, qrX, qrY, qrBox, qrBox, 24);
  ctx.fill();
  ctx.strokeStyle = ORANGE;
  ctx.lineWidth = 5;
  ctx.stroke();

  if (qrSvgElement) {
    const clonedSvg = qrSvgElement.cloneNode(true) as SVGSVGElement;
    clonedSvg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    clonedSvg.setAttribute("width", String(qrSize));
    clonedSvg.setAttribute("height", String(qrSize));
    const xml = new XMLSerializer().serializeToString(clonedSvg);
    const svgBlob = new Blob([xml], { type: "image/svg+xml;charset=utf-8" });
    const svgUrl = URL.createObjectURL(svgBlob);
    try {
      const qrImg = await loadImage(svgUrl);
      if (qrImg) {
        await qrImg.decode?.().catch(() => undefined);
        ctx.drawImage(qrImg, qrX + 24, qrY + 24, qrSize, qrSize);
      }
    } finally {
      URL.revokeObjectURL(svgUrl);
    }
  }

  // Scan instruction & owner phone
  ctx.fillStyle = LIGHT;
  ctx.font = `700 26px ${FONT_HEADING}`;
  ctx.fillText("თუ მიპოვე, დაასკანერე QR კოდი კამერით", width / 2, 1034);

  ctx.fillStyle = ORANGE;
  ctx.font = `800 38px ${FONT_HEADING}`;
  ctx.fillText(tag.emergency_phone, width / 2, 1096);

  ctx.fillStyle = "#e0e0e0";
  ctx.font = `600 22px ${FONT_SANS}`;
  ctx.fillText(
    `პატრონი: ${tag.owner_name}${tag.city ? ` · ${tag.city}` : ""}`,
    width / 2,
    1144,
  );

  if (tag.medical_note.trim()) {
    ctx.fillStyle = "#fca5a5";
    ctx.font = `600 20px ${FONT_SANS}`;
    ctx.fillText(
      `სამედიცინო შენიშვნა: ${tag.medical_note.trim().slice(0, 56)}`,
      width / 2,
      1188,
    );
  }

  ctx.fillStyle = "#8a8a8a";
  ctx.font = `500 18px ${FONT_SANS}`;
  ctx.fillText("PetLog · უსაფრთხო ციფრული საყელო", width / 2, 1244);

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/png"),
  );
  if (!blob) throw new Error("USER:სურათის შენახვა ვერ მოხერხდა.");

  const url = URL.createObjectURL(blob);
  const safeName =
    tag.pet_name.replace(/[/\\:*?"<>|]/g, "").trim().replace(/\s+/g, "-") ||
    "pet";
  const link = document.createElement("a");
  link.href = url;
  link.download = `${safeName}-qr-collar-tag.png`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}
