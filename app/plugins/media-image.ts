import { setMediaImageBase } from "~/providers/media";

// The image provider recognises shop media by its origin, a runtime setting (`NUXT_PUBLIC_MEDIA_BASE_URL`).
export default defineNuxtPlugin({
  name: "media-image",
  enforce: "pre",
  setup() {
    setMediaImageBase(useRuntimeConfig().public.mediaBaseUrl);
  },
});
