<script setup lang="ts">
import { ConfigProvider } from "reka-ui";
import type { RouteLocationNormalized } from "vue-router";
import { Toaster } from "@/components/ui/sonner";
import "vue-sonner/style.css";

const { surface, direction } = useRootAttributes();
const colorMode = useColorMode();
useFontPreload();

// Enamad (Iran's e-commerce trust seal) verifies the site through this meta tag; blank config omits it.
const enamadCode = useRuntimeConfig().public.enamadCode;
if (enamadCode) useHead({ meta: [{ name: "enamad", content: enamadCode }] });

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
