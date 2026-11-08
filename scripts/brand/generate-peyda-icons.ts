// Regenerates the Peyda icon set, the favicon and the header logo from the committed source art
// (`docs/brand/peyda-logo-2000.webp`). Run with `pnpm brand:icons` (or `just brand-icons`); outputs are committed.
// Variant B (#430): full art on a cream tile for app icons, the 8-point star for the favicon and the push badge.
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { encodeIco } from "./ico";
import {
  type Box,
  FULL_ART_BOX,
  STAR_BOX,
  STAR_DISC_RADIUS,
  centre,
  fitInside,
  inkAlphaMap,
  maskDisc,
  opaqueBounds,
} from "./peyda-art";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const SOURCE = resolve(root, "docs/brand/peyda-logo-2000.webp");
const PUBLIC = resolve(root, "public");

type Rgb = [number, number, number];
const CREAM: Rgb = [246, 240, 233]; // #F6F0E9
const INK: Rgb = [17, 17, 17]; // #111111
const WHITE: Rgb = [255, 255, 255];

interface Art {
  alpha: Uint8Array;
  width: number;
  height: number;
}

async function loadLuma(): Promise<{ data: Uint8Array; width: number; height: number }> {
  const { data, info } = await sharp(SOURCE).greyscale().raw().toBuffer({ resolveWithObject: true });
  return { data: new Uint8Array(data), width: info.width, height: info.height };
}

function crop(alpha: Uint8Array, stride: number, box: Box): Art {
  const out = new Uint8Array(box.width * box.height);
  for (let y = 0; y < box.height; y++) {
    const from = (box.top + y) * stride + box.left;
    out.set(alpha.subarray(from, from + box.width), y * box.width);
  }
  return { alpha: out, width: box.width, height: box.height };
}

function trim(art: Art): Art {
  const bounds = opaqueBounds(art.alpha, art.width, art.height);
  if (!bounds) throw new Error("Art crop is empty; the crop boxes no longer match the source.");
  return crop(art.alpha, art.width, bounds);
}

/** An RGBA layer of one flat colour with the art's alpha. */
function inkLayer(art: Art, colour: Rgb): sharp.Sharp {
  const rgba = Buffer.alloc(art.width * art.height * 4);
  for (let i = 0; i < art.alpha.length; i++) {
    rgba[i * 4] = colour[0];
    rgba[i * 4 + 1] = colour[1];
    rgba[i * 4 + 2] = colour[2];
    rgba[i * 4 + 3] = art.alpha[i]!;
  }
  return sharp(rgba, { raw: { width: art.width, height: art.height, channels: 4 } });
}

interface TileOptions {
  size: number;
  /** Art size as a fraction of the tile. */
  fill: number;
  ink: Rgb;
  /** Tile colour; null leaves the tile transparent. */
  background: Rgb | null;
  /** Corner radius as a fraction of the tile; 0 is square, full bleed. */
  radius: number;
}

async function tile(art: Art, { size, fill, ink, background, radius }: TileOptions): Promise<Buffer> {
  const fitted = fitInside(art.width, art.height, Math.round(size * fill));
  const layer = await inkLayer(art, ink).resize(fitted.width, fitted.height, { kernel: "lanczos3" }).png().toBuffer();
  const base = sharp({ create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } });
  const layers: sharp.OverlayOptions[] = [];
  if (background) {
    const [r, g, b] = background;
    const corner = Math.round(size * radius);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${corner}" fill="rgb(${r},${g},${b})"/></svg>`;
    layers.push({ input: Buffer.from(svg), top: 0, left: 0 });
  }
  layers.push({ input: layer, ...centre(size, fitted) });
  return base.composite(layers).png({ compressionLevel: 9 }).toBuffer();
}

async function write(path: string, data: Buffer): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, data);
  console.log(`wrote ${path.slice(root.length + 1)} (${data.length} bytes)`);
}

async function main(): Promise<void> {
  const luma = await loadLuma();
  const alpha = inkAlphaMap(luma.data);
  const full = trim(crop(alpha, luma.width, FULL_ART_BOX));
  const starCrop = crop(alpha, luma.width, STAR_BOX);
  const star = trim({ ...starCrop, alpha: maskDisc(starCrop.alpha, starCrop.width, starCrop.height, STAR_DISC_RADIUS) });

  const app = { ink: INK, background: CREAM } as const;
  await write(`${PUBLIC}/icons/icon-192.png`, await tile(full, { size: 192, fill: 0.82, radius: 0.22, ...app }));
  await write(`${PUBLIC}/icons/icon-512.png`, await tile(full, { size: 512, fill: 0.82, radius: 0.22, ...app }));
  // Full bleed, art inside the 80% maskable safe circle.
  await write(`${PUBLIC}/icons/icon-maskable-512.png`, await tile(full, { size: 512, fill: 0.62, radius: 0, ...app }));
  await write(`${PUBLIC}/icons/apple-touch-icon-180.png`, await tile(full, { size: 180, fill: 0.78, radius: 0, ...app }));
  await write(
    `${PUBLIC}/icons/badge-96.png`,
    await tile(star, { size: 96, fill: 0.86, ink: WHITE, background: null, radius: 0 }),
  );

  const favicon = async (size: number, fill: number) => tile(star, { size, fill, radius: 0.2, ...app });
  const fav16 = await favicon(16, 0.9);
  const fav32 = await favicon(32, 0.86);
  const fav48 = await favicon(48, 0.84);
  await write(`${PUBLIC}/favicon-32.png`, fav32);
  await write(
    `${PUBLIC}/favicon.ico`,
    encodeIco([
      { size: 16, png: fav16 },
      { size: 32, png: fav32 },
      { size: 48, png: fav48 },
    ]),
  );

  // Header logo: black ink on transparent (the UI inverts it in dark mode), with the same breathing room the
  // previous 200 px file had, at 384 px so it stays sharp at 2x of its largest display size (64 CSS px).
  const logo = await tile(full, { size: 384, fill: 0.675, ink: INK, background: null, radius: 0 });
  await write(`${PUBLIC}/logo.webp`, await sharp(logo).webp({ quality: 92, alphaQuality: 100, effort: 6 }).toBuffer());
}

await main();
