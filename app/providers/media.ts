// No app or shared imports here: `@nuxt/image` types this file into the server and node contexts,
// where the app aliases do not resolve, and the production SSR build externalizes a relative import
// of `shared/` with a broken path. The plugin hands the URL builder over instead.
import { defineProvider } from "@nuxt/image/runtime";

type Modifiers = { width?: number; height?: number; fit?: string; format?: string; quality?: string | number };

let resolveSrc: (src: string, modifiers: Modifiers) => string = (src) => src;

/** Set once by `app/plugins/media-image.ts`, with the runtime `public.mediaBaseUrl` bound in. */
export function setMediaImageResolver(resolver: (src: string, modifiers: Modifiers) => string) {
  resolveSrc = resolver;
}

/**
 * The `@nuxt/image` provider for the shop's media (seo-and-performance "Responsive images"): a public
 * media URL becomes a `/_media` variant at the size `<NuxtImg>` asks for (`mediaImageSrc` in
 * `shared/utils/media-image.ts`); any other source (a `blob:` preview, a site asset) is left as it is.
 */
export default defineProvider({
  getImage(src, { modifiers }) {
    return { url: resolveSrc(src, modifiers) };
  },
});
