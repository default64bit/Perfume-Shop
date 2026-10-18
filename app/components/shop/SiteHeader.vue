<script setup lang="ts">
import { IconShoppingBag } from "@tabler/icons-vue";
import IconButton from "~/components/design-system/IconButton.vue";
import PillNav, {
  type PillNavItem,
} from "~/components/design-system/PillNav.vue";
import ShopLogo from "~/components/design-system/ShopLogo.vue";
import { activeNavItem } from "~~/shared/utils/nav";

const { t } = useI18n();
const route = useRoute();
const routes = useShopRoutes();
const error = useError();

// FAQ shows only when site-info reports FAQs; the feed is a later ticket, so it stays hidden
// (the same state as a failed feed) until then.
const hasFaqs = false;

const items = computed<PillNavItem[]>(() => {
  // Error pages (including 404 on an otherwise valid-looking path) activate nothing.
  const active = error.value ? null : activeNavItem(route.path);
  return [
    {
      key: "home",
      label: t("nav.home"),
      to: routes.home(),
      active: active === "home",
    },
    {
      key: "shop",
      label: t("nav.shop"),
      to: routes.shop(),
      active: active === "shop",
    },
    {
      key: "about",
      label: t("nav.about"),
      to: routes.about(),
      active: active === "about",
    },
    ...(hasFaqs
      ? [{ key: "faq", label: t("nav.faq"), to: routes.faq(), active: false }]
      : []),
  ];
});
</script>

<template>
  <header
    class="bg-shop-bg border-shop-line sticky top-0 z-40"
    data-slot="site-header"
  >
    <div
      class="px-shop-page mx-auto flex h-21.75 max-w-[calc(1312px+2*var(--spacing-shop-page))] items-center gap-6"
    >
      <div class="flex flex-1 items-center">
        <ShopLogo />
      </div>
      <PillNav :items="items" :label="t('nav.header')" />
      <div class="flex flex-1 items-center justify-end gap-3">
        <LanguageSwitch variant="header" />
        <AppearanceSwitch variant="mobile-bar" />
        <IconButton
          class="border-[3px] hover:border-foreground transition-all"
          :label="t('nav.cart')"
          :to="routes.cart()"
        >
          <IconShoppingBag aria-hidden="true" :size="20" />
        </IconButton>
        <AuthSlot />
      </div>
    </div>
  </header>
</template>
