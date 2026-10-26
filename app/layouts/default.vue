<script setup lang="ts">
import { useMediaQuery } from "@vueuse/core";
import { chromeSets } from "~~/shared/utils/shell-chrome";

// The single storefront layout. One breakpoint (`lg`, 1024 px) decides which chrome is shown. The
// server cannot know the viewport (the HTML is shared-cached), so until hydration both sets are
// rendered and CSS hides the wrong one; after hydration only the matching set stays in the DOM.
// The hide classes are static, so the first client render equals the server HTML (no hydration
// mismatch, no generated-id drift) and the swap that follows moves nothing.
const { t } = useI18n();
const isDesktop = useMediaQuery("(min-width: 1024px)");
const hydrated = ref(false);
onMounted(() => (hydrated.value = true));
const chrome = computed(() => chromeSets(hydrated.value, isDesktop.value));
</script>

<template>
  <div class="bg-shop-bg text-shop-ink flex min-h-dvh flex-col">
    <a
      href="#main"
      class="bg-shop-inverse text-shop-inverse-ink rounded-shop-pill focus:ring-shop-ring sr-only z-50 px-4 py-2 text-sm font-medium focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:ring-2"
    >
      {{ t("a11y.skipToContent") }}
    </a>
    <SiteHeader v-if="chrome.desktop" class="max-lg:hidden" />
    <MobileTopBar v-if="chrome.mobile" class="lg:hidden" />
    <main
      id="main"
      tabindex="-1"
      class="flex-1 scroll-mt-21.75 pb-[calc(95px+env(safe-area-inset-bottom))] lg:mt-6 outline-none lg:pb-0"
    >
      <slot />
    </main>
    <SiteFooter />
    <MobileTabBar v-if="chrome.mobile" class="lg:hidden" />
    <PerfumeDialogHost />
    <SignInDialogHost />
  </div>
</template>
