/**
 * The storefront's resized-image URLs (seo-and-performance "Responsive images"). The public bucket
 * holds one processed object per image (at most 2400 px on its longest side, admin-media spec); the
 * `@nuxt/image` provider in `app/providers/media.ts` points each `<NuxtImg>` at `/_media/<key>` with
 * the size it is shown at, and `server/routes/_media/[...key].get.ts` resizes and re-encodes it.
 * Shared by both sides so the URL the browser asks for is the URL the server accepts.
 */

export const MEDIA_IMAGE_PATH = "/_media";

/** No variant is wider or taller than the stored original. */
export const MEDIA_IMAGE_MAX_SIDE = 2400;
export const MEDIA_IMAGE_DEFAULT_QUALITY = 75;

export const MEDIA_IMAGE_FORMATS = ["webp", "jpeg", "png"] as const;
export type MediaImageFormat = (typeof MEDIA_IMAGE_FORMATS)[number];

export const MEDIA_IMAGE_FITS = ["cover", "contain", "fill", "inside", "outside"] as const;
export type MediaImageFit = (typeof MEDIA_IMAGE_FITS)[number];

/**
 * A public-bucket object key: slash-separated plain segments ending in an image extension. No `..`,
 * no empty segment and no leading slash, so a key can never leave the public bucket's namespace.
 */
const OBJECT_KEY_PATTERN = /^[\w-]+(?:\/[\w-]+)*\.(?:jpe?g|png|webp)$/i;

export const isMediaObjectKey = (key: string): boolean => OBJECT_KEY_PATTERN.test(key);

/**
 * The object key of a public media URL (`public.mediaBaseUrl` plus the key, as `publicMediaUrl`
 * builds it), or null for any other source: another origin, a `blob:` preview, a site asset.
 */
export function mediaObjectKeyOf(src: string, mediaBaseUrl: string): string | null {
  const base = mediaBaseUrl.replace(/\/+$/, "");
  if (!base || !src.startsWith(`${base}/`)) return null;
  const key = src.slice(base.length + 1).split(/[?#]/, 1)[0]!;
  return isMediaObjectKey(key) ? key : null;
}

export interface MediaImageOptions {
  width?: number;
  height?: number;
  fit?: MediaImageFit;
  format: MediaImageFormat;
  quality: number;
}

/** The query of a variant, in one fixed order so the same variant is always the same URL. */
export function mediaImageQuery(options: MediaImageOptions): string {
  const params = new URLSearchParams();
  if (options.width) params.set("w", String(options.width));
  if (options.height) params.set("h", String(options.height));
  if (options.fit && options.width && options.height) params.set("fit", options.fit);
  params.set("f", options.format);
  params.set("q", String(options.quality));
  return params.toString();
}

export function mediaImageUrl(key: string, options: MediaImageOptions): string {
  return `${MEDIA_IMAGE_PATH}/${key}?${mediaImageQuery(options)}`;
}

const pick = <T extends string>(allowed: readonly T[], value: unknown): T | undefined =>
  allowed.includes(value as T) ? (value as T) : undefined;

/** The modifiers `<NuxtImg>` passes to its provider (width and height already parsed to numbers). */
export interface MediaImageModifiers {
  width?: number;
  height?: number;
  fit?: string;
  format?: string;
  quality?: string | number;
}

/**
 * The URL `<NuxtImg>` should load for `src`: a `/_media` variant for a public media URL (WebP unless
 * another known format is named, cover when both sides are set), or `src` itself for anything else.
 */
export function mediaImageSrc(src: string, mediaBaseUrl: string, modifiers: MediaImageModifiers): string {
  const key = mediaObjectKeyOf(src, mediaBaseUrl);
  if (!key) return src;
  const quality = Number(modifiers.quality);
  return mediaImageUrl(key, {
    width: modifiers.width || undefined,
    height: modifiers.height || undefined,
    fit: pick<MediaImageFit>(MEDIA_IMAGE_FITS, modifiers.fit) ?? "cover",
    format: pick<MediaImageFormat>(MEDIA_IMAGE_FORMATS, modifiers.format) ?? "webp",
    quality: Number.isInteger(quality) && quality >= 1 && quality <= 100 ? quality : MEDIA_IMAGE_DEFAULT_QUALITY,
  });
}
