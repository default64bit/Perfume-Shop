// Pure geometry and pixel maths for the Peyda icon generator (no image I/O, so it is unit-testable).

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The art is black ink on cream: white-ish pixels are transparent, dark pixels opaque, a linear ramp between. */
const PAPER_LUMA = 200;
const INK_LUMA = 60;

export function inkAlpha(luma: number): number {
  if (luma > PAPER_LUMA) return 0;
  if (luma < INK_LUMA) return 255;
  return Math.trunc(((PAPER_LUMA - luma) / (PAPER_LUMA - INK_LUMA)) * 255);
}

export function inkAlphaMap(luma: Uint8Array): Uint8Array {
  return Uint8Array.from(luma, inkAlpha);
}

/** Crop boxes into the 2000 px source art. */
export const FULL_ART_BOX: Box = { left: 240, top: 290, width: 1460, height: 1475 };
export const STAR_BOX: Box = { left: 745, top: 830, width: 260, height: 260 };
/** The star crop keeps only the 8-point star: a disc, so the neighbouring art is masked out. */
export const STAR_DISC_RADIUS = 112;

/** Zero the alpha outside a centred disc. */
export function maskDisc(alpha: Uint8Array, width: number, height: number, radius: number): Uint8Array {
  const out = new Uint8Array(alpha);
  const cx = width / 2;
  const cy = height / 2;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      if (dx * dx + dy * dy > radius * radius) out[y * width + x] = 0;
    }
  }
  return out;
}

/** Bounding box of the non-transparent pixels, or null when the mask is empty. */
export function opaqueBounds(alpha: Uint8Array, width: number, height: number): Box | null {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (alpha[y * width + x] === 0) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return maxX < 0 ? null : { left: minX, top: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

/** Largest size that keeps the aspect ratio inside a square of `limit` px (never zero). */
export function fitInside(width: number, height: number, limit: number): { width: number; height: number } {
  const scale = limit / Math.max(width, height);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Top-left offset that centres an `inner` box in a square `outer` px canvas. */
export function centre(outer: number, inner: { width: number; height: number }): { left: number; top: number } {
  return { left: Math.floor((outer - inner.width) / 2), top: Math.floor((outer - inner.height) / 2) };
}
