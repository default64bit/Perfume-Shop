<script setup lang="ts">
import ShopLogo from "~/components/design-system/ShopLogo.vue";
import { activeNavItem } from "~~/shared/utils/nav";

const { t, locale } = useI18n();
const route = useRoute();
const routes = useShopRoutes();
const error = useError();
const siteInfo = useSiteInfo();

const lang = computed(() => (locale.value === "en" ? "en" : "fa"));
const hasBlog = computed(() => siteInfo.visibility.value.blog[lang.value]);
const blogActive = computed(() => !error.value && activeNavItem(route.path) === "blog");
</script>

<template>
  <header class="bg-shop-bg border-shop-line sticky top-0 z-40 flex h-15 items-center justify-between gap-3 border-b px-4" data-slot="mobile-top-bar">
    <ShopLogo />
    <NuxtLink
      v-if="hasBlog"
      :to="routes.blog()"
      :aria-current="blogActive ? 'page' : undefined"
      data-slot="mobile-top-bar-blog"
      class="focus-visible:ring-shop-ring ring-offset-shop-bg rounded-shop-pill inline-flex h-9 items-center px-3.5 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
      :class="blogActive ? 'bg-shop-inverse text-shop-inverse-ink' : 'text-shop-muted hover:bg-shop-soft hover:text-shop-ink'"
    >
      {{ t("nav.blog") }}
    </NuxtLink>
  </header>
</template>
