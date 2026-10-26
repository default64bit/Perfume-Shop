<script setup lang="ts">
// Profile section navigation (profile spec "Profile shell and section navigation"). On `lg` and up a
// sidebar card at inline-start; below it a sticky row of pills under the logo bar that is a
// touch-draggable shadcn carousel (free drag, direction follows the locale) with the active pill
// scrolled into view. Every item is a link and `aria-current="page"` marks the active one (Orders stays
// active while one of its order dialogs is open). The Orders item carries a chip with the shopper's
// total orders, left out at zero.
// The server cannot know the viewport (profile pages are SSR), so both sets render until hydration
// and CSS shows the right one; afterwards only the matching set stays in the DOM (see `chromeSets`).
import { IconHeart, IconMapPin, IconPackage, IconUser, IconWallet } from "@tabler/icons-vue";
import { useMediaQuery } from "@vueuse/core";
import type { Component } from "vue";
import { activeProfileSection, PROFILE_SECTIONS, type ProfileSection } from "~~/shared/utils/nav";
import { chromeSets } from "~~/shared/utils/shell-chrome";
import { Carousel, CarouselContent, CarouselItem } from "~/components/ui/carousel";

defineOptions({ inheritAttrs: false });

const { t, locale } = useI18n();
const route = useRoute();
const routes = useShopRoutes();

const ICONS: Record<ProfileSection, Component> = {
  account: IconUser,
  addresses: IconMapPin,
  wallet: IconWallet,
  orders: IconPackage,
  favorites: IconHeart,
};
const HREFS: Record<ProfileSection, () => string> = {
  account: routes.profile,
  addresses: routes.addresses,
  wallet: routes.wallet,
  orders: routes.orders,
  favorites: routes.favorites,
};

const active = computed(() => activeProfileSection(route.path));
const orderCounts = useOrderCounts();
const items = computed(() =>
  PROFILE_SECTIONS.map((section) => ({
    section,
    label: t(`profile.sections.${section}`),
    to: HREFS[section](),
    icon: ICONS[section],
    active: active.value === section,
    count: section === "orders" ? (orderCounts.value?.total ?? 0) : 0,
  })),
);
const activeIndex = computed(() => items.value.findIndex((item) => item.active));

const isDesktop = useMediaQuery("(min-width: 1024px)");
const hydrated = ref(false);
onMounted(() => (hydrated.value = true));
const sets = computed(() => chromeSets(hydrated.value, isDesktop.value));

const dir = computed(() => (locale.value === "en" ? "ltr" : "rtl"));
const options = computed(() => pillCarouselOptions(dir.value));
const pills = useActivePillScroll(activeIndex, dir.value);

const linkBase =
  "focus-visible:ring-shop-ring ring-offset-shop-bg rounded-shop-pill inline-flex items-center gap-2 text-sm font-medium whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-offset-2";
const activeClass = "bg-shop-inverse text-shop-inverse-ink";
</script>

<template>
  <nav
    v-if="sets.desktop"
    :aria-label="t('profile.nav.label')"
    data-slot="profile-nav"
    data-variant="sidebar"
    class="bg-shop-surface border-shop-line rounded-shop-panel flex w-65 shrink-0 flex-col gap-1 self-start border p-2 max-lg:hidden"
  >
    <NuxtLink
      v-for="item in items"
      :key="item.section"
      :to="item.to"
      :data-section="item.section"
      :aria-current="item.active ? 'page' : undefined"
      :class="[linkBase, 'h-10.5 px-4', item.active ? activeClass : 'text-shop-ink hover:bg-shop-soft']"
    >
      <component :is="item.icon" aria-hidden="true" :size="18" />
      {{ item.label }}
      <CountChip v-if="item.count > 0" :count="item.count" :active="item.active" class="ms-auto" />
    </NuxtLink>
  </nav>

  <nav
    v-if="sets.mobile"
    :aria-label="t('profile.nav.label')"
    data-slot="profile-nav"
    data-variant="pills"
    class="bg-shop-bg sticky top-15 z-30 -mx-shop-page py-2 lg:hidden"
  >
    <!-- Keyed by direction so a locale switch builds the carousel again with the right axis. -->
    <Carousel
      :key="dir"
      :opts="options"
      class="px-shop-page outline-none"
      :aria-label="t('profile.nav.label')"
      @init-api="pills.onInit"
      @keydown.capture="pills.onKeydownCapture"
    >
      <CarouselContent class="-ms-2 py-0.5">
        <CarouselItem v-for="item in items" :key="item.section" class="basis-auto ps-2">
          <NuxtLink
            :to="item.to"
            :data-section="item.section"
            :aria-current="item.active ? 'page' : undefined"
            :class="[
              linkBase,
              'h-10 border px-4',
              item.active ? `${activeClass} border-shop-inverse` : 'bg-shop-surface border-shop-line text-shop-ink',
            ]"
          >
            <component :is="item.icon" aria-hidden="true" :size="18" />
            {{ item.label }}
            <CountChip v-if="item.count > 0" :count="item.count" :active="item.active" />
          </NuxtLink>
        </CarouselItem>
      </CarouselContent>
    </Carousel>
  </nav>
</template>
