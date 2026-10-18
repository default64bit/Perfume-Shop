<script setup lang="ts">
import { useMediaQuery } from "@vueuse/core";

// The single storefront layout. One viewport gate (`lg`, 1024 px) decides which chrome exists:
// the other set is not rendered at all, so only one set of landmarks and focus targets is ever in
// the DOM. The server renders the desktop set (the SSR width is 1024).
const { t } = useI18n();
const isDesktop = useMediaQuery("(min-width: 1024px)");
</script>

<template>
  <div class="bg-shop-bg text-shop-ink flex min-h-dvh flex-col">
    <a
      href="#main"
      class="bg-shop-inverse text-shop-inverse-ink rounded-shop-pill focus:ring-shop-ring sr-only z-50 px-4 py-2 text-sm font-medium focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:ring-2"
    >
      {{ t("a11y.skipToContent") }}
    </a>
    <SiteHeader v-if="isDesktop" />
    <MobileTopBar v-else />
    <main id="main" tabindex="-1" class="flex-1 scroll-mt-21.75 outline-none" :class="{ 'pb-[calc(95px+env(safe-area-inset-bottom))]': !isDesktop }">
      <slot />
    </main>
    <SiteFooter />
    <MobileTabBar v-if="!isDesktop" />
    <SignInDialogHost />
  </div>
</template>
