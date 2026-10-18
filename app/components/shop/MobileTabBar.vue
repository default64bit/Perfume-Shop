<script setup lang="ts">
import { IconHome, IconLogin, IconShoppingBag, IconUser, IconBuildingStore } from "@tabler/icons-vue";
import { activeTab } from "~~/shared/utils/nav";

const { t } = useI18n();
const route = useRoute();
const routes = useShopRoutes();
const dialog = useSignInDialog();
const { state } = useAuthSession();
const error = useError();

const active = computed(() => (error.value ? null : activeTab(route.path)));
const tabClass = (isActive: boolean) => [
  "rounded-shop-pill focus-visible:ring-shop-ring flex h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium outline-none focus-visible:ring-2",
  isActive ? "bg-shop-soft text-shop-ink" : "text-shop-muted",
];
</script>

<template>
  <nav
    :aria-label="t('nav.mobile')"
    data-slot="mobile-tab-bar"
    class="bg-shop-popover border-shop-line rounded-shop-pill shadow-shop-md fixed inset-x-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-40 mx-auto flex h-16.75 max-w-89.5 items-center gap-1 border p-1.5"
  >
    <NuxtLink :to="routes.home()" :aria-current="active === 'home' ? 'page' : undefined" :class="tabClass(active === 'home')">
      <IconHome aria-hidden="true" :size="22" />
      <span>{{ t("nav.home") }}</span>
    </NuxtLink>
    <NuxtLink :to="routes.shop()" :aria-current="active === 'shop' ? 'page' : undefined" :class="tabClass(active === 'shop')">
      <IconBuildingStore aria-hidden="true" :size="22" />
      <span>{{ t("nav.shop") }}</span>
    </NuxtLink>
    <NuxtLink :to="routes.cart()" :aria-current="active === 'cart' ? 'page' : undefined" :class="tabClass(active === 'cart')">
      <IconShoppingBag aria-hidden="true" :size="22" />
      <span>{{ t("nav.cart") }}</span>
    </NuxtLink>
    <!-- Fourth tab: skeleton until the session is known, then Profile (link) or Login (button). -->
    <span v-if="state === 'loading'" aria-hidden="true" data-slot="tab-skeleton" :class="tabClass(false)">
      <IconUser :size="22" />
      <span class="bg-shop-soft h-3 w-10 rounded-full motion-safe:animate-pulse" />
    </span>
    <NuxtLink
      v-else-if="state === 'user' || state === 'admin'"
      :to="routes.profile()"
      :aria-current="active === 'profile' ? 'page' : undefined"
      :class="tabClass(active === 'profile')"
    >
      <IconUser aria-hidden="true" :size="22" />
      <span>{{ t("nav.profile") }}</span>
    </NuxtLink>
    <button v-else type="button" :class="tabClass(false)" @click="dialog.open()">
      <IconLogin aria-hidden="true" :size="22" />
      <span>{{ t("nav.login") }}</span>
    </button>
  </nav>
</template>
