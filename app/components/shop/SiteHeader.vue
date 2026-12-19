<script setup lang="ts">
import PillNav, {
  type PillNavItem,
} from "~/components/design-system/PillNav.vue";
import ShopLogo from "~/components/design-system/ShopLogo.vue";
import { activeNavItem } from "~~/shared/utils/nav";

const { t, locale } = useI18n();
const route = useRoute();
const routes = useShopRoutes();
const error = useError();
const overlays = useHeaderOverlayStore();
const lang = computed(() => (locale.value === "en" ? "en" : "fa"));
// The scrim covers the whole page, header included; the control that opened the overlay sits above it.
const scrimmed = computed(
  () => overlays.active === "cart" || overlays.active === "avatar",
);

// FAQ and Blog show only when site-info reports them for the active locale; a failed feed hides them, loading reserves space.
const siteInfo = useSiteInfo();
const hasFaqs = computed(() => siteInfo.visibility.value.faq);
const hasBlog = computed(() => siteInfo.visibility.value.blog[lang.value]);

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
    ...(hasBlog.value
      ? [
          {
            key: "blog",
            label: t("nav.blog"),
            to: routes.blog(),
            active: active === "blog",
          },
        ]
      : []),
    {
      key: "about",
      label: t("nav.about"),
      to: routes.about(),
      active: active === "about",
      prefetch: false,
    },
    ...(hasFaqs.value
      ? [{ key: "faq", label: t("nav.faq"), to: routes.faq(), active: false }]
      : []),
  ];
});
</script>

<template>
  <header
    class="border-shop-line sticky top-4 z-40 lg:mx-2"
    data-slot="site-header"
  >
    <!-- The header's blur lives on its own layer: a `backdrop-filter` on the header itself would make
         it a backdrop root, so the scrim's blur could not reach the page behind it. -->
    <div
      class="bg-shop-bg/20 absolute inset-0 -z-10 backdrop-blur-md shadow-2xl/10 border border-shop-line/30 w-full max-w-[calc(1312px+2*var(--spacing-shop-page))] mx-auto rounded-full"
      aria-hidden="true"
    />
    <HeaderBackdrop v-if="scrimmed" />
    <div
      class="px-shop-page mx-auto flex h-21.75 max-w-[calc(1312px+2*var(--spacing-shop-page))] items-center gap-6"
    >
      <div class="flex flex-1 items-center">
        <ShopLogo />
      </div>
      <PillNav
        :items="items"
        :label="t('nav.header')"
        :pending="siteInfo.isLoading.value"
      >
        <template #item-shop="{ item }">
          <MegaMenu :label="item.label" :active="item.active" />
        </template>
      </PillNav>
      <div class="flex flex-1 items-center justify-end gap-3">
        <CartPopover>
          <CartContent><template #footer><CartDropdownFooter /></template></CartContent>
        </CartPopover>
        <AuthSlot />
      </div>
    </div>
  </header>
</template>
