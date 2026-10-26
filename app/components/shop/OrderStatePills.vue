<script setup lang="ts">
// The Orders filter (Figma `Order filter` 143:440, resolved by the Orders effort): All plus the eight
// states, each with a count chip of its orders (All: every order; no chip at zero). Every pill is a link to `?state=<state>` (All carries no parameter), so the
// filter is shareable and Back works; `aria-current` marks the active one. Below `lg` the pills are the
// profile nav's touch-drag carousel with the active pill scrolled into view; from `lg` they wrap.
import { useMediaQuery } from "@vueuse/core";
import { ORDER_STATES, type OrderState } from "~~/shared/constants/database-enums";
import { orderStateKey, stateQuery } from "~~/shared/utils/profile-orders";
import { chromeSets } from "~~/shared/utils/shell-chrome";
import { Carousel, CarouselContent, CarouselItem } from "~/components/ui/carousel";

const props = defineProps<{ active: OrderState | null }>();
const { t, locale } = useI18n();
const routes = useShopRoutes();

const counts = useOrderCounts();
const countOf = (state: OrderState | null) => (counts.value ? (state ? counts.value.byState[state] : counts.value.total) : 0);
const pills = computed(() =>
  [null, ...ORDER_STATES].map((state) => ({ state: state as OrderState | null, label: t(`profile.orders.states.${orderStateKey(state)}`), active: props.active === state, count: countOf(state) })),
);
const activeIndex = computed(() => pills.value.findIndex((pill) => pill.active));

const isDesktop = useMediaQuery("(min-width: 1024px)");
const hydrated = ref(false);
onMounted(() => (hydrated.value = true));
const sets = computed(() => chromeSets(hydrated.value, isDesktop.value));
const dir = computed(() => (locale.value === "en" ? "ltr" : "rtl"));
const options = computed(() => pillCarouselOptions(dir.value));
const scroll = useActivePillScroll(activeIndex, dir.value);

const pillBase =
  "focus-visible:ring-shop-ring ring-offset-shop-bg rounded-shop-pill inline-flex h-10 items-center gap-2 border px-4 text-sm font-medium whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-offset-2";
const pillClass = (active: boolean) => [pillBase, active ? "bg-shop-inverse text-shop-inverse-ink border-shop-inverse" : "bg-shop-surface border-shop-line text-shop-ink hover:bg-shop-soft"];
const to = (state: OrderState | null) => ({ path: routes.orders(), query: stateQuery(state) });
</script>

<template>
  <nav :aria-label="t('profile.orders.filterLabel')" data-slot="order-filter">
    <ul v-if="sets.desktop" data-variant="wrap" class="flex flex-wrap gap-2 max-lg:hidden">
      <li v-for="pill in pills" :key="pill.state ?? 'all'">
        <NuxtLink :to="to(pill.state)" :data-state="pill.state ?? 'all'" :aria-current="pill.active ? 'true' : undefined" :class="pillClass(pill.active)">{{ pill.label }}<CountChip v-if="pill.count > 0" :count="pill.count" :active="pill.active" /></NuxtLink>
      </li>
    </ul>
    <div v-if="sets.mobile" data-variant="carousel" class="-mx-shop-page lg:hidden">
      <Carousel :key="dir" :opts="options" class="px-shop-page outline-none" @init-api="scroll.onInit" @keydown.capture="scroll.onKeydownCapture">
        <CarouselContent class="-ms-2 py-0.5">
          <CarouselItem v-for="pill in pills" :key="pill.state ?? 'all'" class="basis-auto ps-2">
            <NuxtLink :to="to(pill.state)" :data-state="pill.state ?? 'all'" :aria-current="pill.active ? 'true' : undefined" :class="pillClass(pill.active)">{{ pill.label }}<CountChip v-if="pill.count > 0" :count="pill.count" :active="pill.active" /></NuxtLink>
          </CarouselItem>
        </CarouselContent>
      </Carousel>
    </div>
  </nav>
</template>
