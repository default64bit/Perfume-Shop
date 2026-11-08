// Plain package and relative imports only: `@nuxt/image` types this file into the server and node
// contexts too, where the app aliases and `nuxt/app` break the server's auto-import types.
import { defineProvider } from "@nuxt/image/runtime";
import {
  MEDIA_IMAGE_DEFAULT_QUALITY,
  MEDIA_IMAGE_FITS,
  MEDIA_IMAGE_FORMATS,
  mediaImageUrl,
  mediaObjectKeyOf,
  type MediaImageFit,
  type MediaImageFormat,
} from "../../shared/utils/media-image";

let mediaBaseUrl = "";

/** Set once by `app/plugins/media-image.ts` from `public.mediaBaseUrl`, which is the same for every request. */
export function setMediaImageBase(url: string) {
  mediaBaseUrl = url;
}

const pick = <T extends string>(allowed: readonly T[], value: unknown): T | undefined =>
  allowed.includes(value as T) ? (value as T) : undefined;

/**
 * The `@nuxt/image` provider for the shop's media (seo-and-performance "Responsive images"). A
 * public media URL becomes a `/_media` variant at the width and height `<NuxtImg>` asks for,
 * WebP unless a format is named. The media origin is a runtime setting, so the plugin hands it over
 * rather than it being baked into the build. Any other source (a `blob:` preview, a site asset) is
 * left as it is.
 */
export default defineProvider({
  getImage(src, { modifiers }) {
    const key = mediaObjectKeyOf(src, mediaBaseUrl);
    if (!key) return { url: src };
    const quality = Number(modifiers.quality);
    return {
      url: mediaImageUrl(key, {
        width: modifiers.width || undefined,
        height: modifiers.height || undefined,
        fit: pick<MediaImageFit>(MEDIA_IMAGE_FITS, modifiers.fit) ?? "cover",
        format: pick<MediaImageFormat>(MEDIA_IMAGE_FORMATS, modifiers.format) ?? "webp",
        quality: Number.isInteger(quality) && quality >= 1 && quality <= 100 ? quality : MEDIA_IMAGE_DEFAULT_QUALITY,
      }),
    };
  },
});
