<script setup lang="ts">
import { ConfigProvider } from "reka-ui";
import type { RouteLocationNormalized } from "vue-router";
import { buildVerificationMetaTags } from "~~/shared/utils/site-verification";
import { Toaster } from "@/components/ui/sonner";
import "vue-sonner/style.css";

const { surface, direction } = useRootAttributes();
const colorMode = useColorMode();
useFontPreload();

// Enamad, Google Search Console, and Bing Webmaster Tools site verification meta tags; blank config omits each tag.
const publicConfig = useRuntimeConfig().public;
const verificationMeta = buildVerificationMetaTags({
  enamadCode: publicConfig.enamadCode,
  googleSiteVerification: publicConfig.googleSiteVerification,
  bingSiteVerification: publicConfig.bingSiteVerification,
});
if (verificationMeta.length > 0) useHead({ meta: verificationMeta.map(({ name, content }) => ({ name, content })) });

// While the product dialog is open the address is the perfume's, but the page behind it stays the
// one it was opened from (so its batches, scroll offset and filters are untouched): the router's
// route is replaced by the stored background route for display. Closed on the server and at hydration.
const router = useRouter();
const dialog = usePerfumeDialogStore();
const backgroundRoute = computed(() => (dialog.backgroundPath ? (router.resolve(dialog.backgroundPath) as RouteLocationNormalized) : undefined));

// Storefront toasts open at the inline-start edge; the admin keeps Sonner's default.
const toastPosition = computed(() =>
  surface.value === "storefront"
    ? direction.value === "rtl"
      ? "top-right"
      : "top-left"
    : "bottom-right",
);
</script>

<template>
  <ConfigProvider :dir="direction" :scroll-body="false">
    <NuxtLayout>
      <NuxtPage :route="backgroundRoute" />
    </NuxtLayout>
    <ClientOnly>
      <Toaster
        close-button
        :dir="direction"
        :theme="colorMode.value === 'dark' ? 'dark' : 'light'"
        :position="toastPosition"
      />
    </ClientOnly>
  </ConfigProvider>
</template>
