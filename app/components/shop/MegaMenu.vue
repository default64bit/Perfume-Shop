<script setup lang="ts">
/**
 * Desktop Shop mega menu (storefront-shell spec, "Shop mega menu"): a Reka NavigationMenu whose only
 * item is the "Shop" trigger. The rail (Brands, Notes, Popular) is plain buttons with our own
 * logical-direction arrow handling; each panel has its own loading, empty and error state, and the
 * "View the shop" link works whatever the menu data does.
 */
import {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuItem,
  NavigationMenuList,
  NavigationMenuTrigger,
} from "@/components/ui/navigation-menu";
import { Skeleton } from "@/components/ui/skeleton";
import {
  MEGA_PANELS,
  formatToman,
  railKeyAction,
  type MegaPanel,
} from "~~/shared/utils/mega-menu";
import { IconChevronRight } from "@tabler/icons-vue";

defineProps<{ label: string; active: boolean }>();

// Reka wraps the list in a `position: relative` div; make it static so the panel anchors to the header.
const WRAPPER_CLASS = "static max-w-none flex-none [&>div]:static!";

// The shadcn trigger style paints `bg-muted` on focus, hover and while open (`data-open:` and
// `data-popup-open:`); each state is overridden here so the pill's own background and text color stay a
// matching pair (the inverse ink on the muted background was unreadable).
const TRIGGER_ACTIVE =
  "bg-shop-inverse text-shop-inverse-ink hover:bg-shop-inverse focus:bg-shop-inverse data-open:bg-shop-inverse data-open:hover:bg-shop-inverse data-open:focus:bg-shop-inverse data-popup-open:bg-shop-inverse data-popup-open:hover:bg-shop-inverse";
const TRIGGER_IDLE =
  "text-shop-muted hover:bg-shop-soft hover:text-shop-ink focus:bg-shop-soft data-open:text-shop-ink data-open:bg-shop-soft data-open:hover:bg-shop-soft data-open:focus:bg-shop-soft data-popup-open:bg-shop-soft data-popup-open:hover:bg-shop-soft bg-transparent";

const { t, locale } = useI18n();
const route = useRoute();
const routes = useShopRoutes();
const menuData = useCatalogMenu();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const dir = computed(() => (locale.value === "en" ? "ltr" : "rtl"));

const isOpen = useHeaderOverlay("menu");
const value = computed({
  get: () => (isOpen.value ? "shop" : ""),
  set: (next: string) => (isOpen.value = next === "shop"),
});
const activePanel = ref<MegaPanel>("brands");
const panelEl = ref<HTMLElement | null>(null);
const railEl = ref<HTMLElement | null>(null);

// Brands is active every time the menu opens; the data loads on the first open at the latest.
watch(isOpen, (open) => {
  if (!open) return;
  activePanel.value = "brands";
  menuData.request();
});
// Reka does not close on programmatic navigation.
watch(
  () => route.fullPath,
  () => (isOpen.value = false),
);

const railIndex = computed(() => MEGA_PANELS.indexOf(activePanel.value));

function onRailKey(event: KeyboardEvent) {
  const action = railKeyAction(event.key, dir.value, railIndex.value);
  if (!action) {
    // The inline-start arrow does nothing in the rail; swallow it so the navigation menu's own handling
    // (which ignores direction) cannot move focus out of the rail.
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      event.stopPropagation();
    }
    return;
  }
  event.preventDefault();
  // The rail owns these keys: letting them bubble to the navigation menu's content would let its own
  // arrow-key focus handling move focus as well (it landed on the "View the shop" link).
  event.stopPropagation();
  if (action.type === "move") {
    activePanel.value = MEGA_PANELS[action.index]!;
    nextTick(() => railEl.value?.querySelectorAll<HTMLElement>("button").item(action.index)?.focus());
  } else {
    nextTick(() =>
      panelEl.value?.querySelector<HTMLElement>("a, button")?.focus(),
    );
  }
}

const entries = computed(() => menuData.menu.value);
const nameOf = (name: { fa: string; en: string }) =>
  locale.value === "en" ? name.en : name.fa;
const altOf = (alt: { fa: string; en: string }, fallback: string) =>
  (locale.value === "en" ? alt.en : alt.fa) || fallback;
const panelState = computed(() => {
  if (menuData.isError.value) return "error";
  if (!entries.value) return "loading";
  return entries.value[activePanel.value].length === 0 ? "empty" : "ready";
});
</script>

<template>
  <NavigationMenu
    v-model="value"
    :viewport="false"
    :dir="dir"
    :class="WRAPPER_CLASS"
    data-slot="mega-menu"
  >
    <ScrollLock :locked="isOpen" />
    <NavigationMenuList>
      <NavigationMenuItem value="shop" class="static">
        <NavigationMenuTrigger
          class="rounded-shop-pill h-9.25 px-4 text-sm font-medium"
          :class="active ? TRIGGER_ACTIVE : TRIGGER_IDLE"
          :aria-current="active ? 'page' : undefined"
          @pointerenter="menuData.request()"
          @focus="menuData.request()"
        >
          {{ label }}
        </NavigationMenuTrigger>
        <NavigationMenuContent
          class="bg-shop-popover border-shop-line rounded-3xl! shadow-shop-lg inset-e-0 mx-auto mt-2 w-[760px] max-w-[calc(100vw-2rem)] border p-0 md:w-[760px]"
        >
          <div class="flex min-h-72">
            <div
              ref="railEl"
              data-slot="mega-rail"
              class="border-shop-line flex w-56 shrink-0 flex-col gap-1 p-3"
              role="group"
              :aria-label="t('megaMenu.rail')"
              @keydown="onRailKey"
            >
              <button
                v-for="panel in MEGA_PANELS"
                :key="panel"
                type="button"
                :data-active="activePanel === panel"
                :aria-controls="`mega-panel-${panel}`"
                :aria-current="activePanel === panel ? 'true' : undefined"
                :tabindex="activePanel === panel ? 0 : -1"
                class="rounded-xl text-shop-ink hover:bg-shop-soft focus-visible:ring-shop-ring flex items-center justify-between px-4 py-2.5 text-start text-sm font-medium outline-none focus-visible:ring-2"
                :class="activePanel === panel && 'bg-shop-soft'"
                @pointerenter="
                  (e: PointerEvent) =>
                    e.pointerType === 'mouse' && (activePanel = panel)
                "
                @click="activePanel = panel"
              >
                {{ t(`megaMenu.${panel}`) }}
                <IconChevronRight
                  aria-hidden="true"
                  :size="16"
                  class="rtl:rotate-180"
                />
              </button>
              <NuxtLink
                :to="routes.shop()"
                class="text-shop-ink mt-auto px-4 py-2 text-sm font-semibold underline-offset-4 hover:underline"
                @click="isOpen = false"
              >
                {{ t("megaMenu.viewShop") }}
              </NuxtLink>
            </div>
            <span class="border-shop-line my-4 border-e"></span>

            <div
              ref="panelEl"
              :id="`mega-panel-${activePanel}`"
              data-slot="mega-panel"
              class="min-w-0 flex-1 p-5"
            >
              <div
                v-if="panelState === 'loading'"
                data-slot="mega-loading"
                aria-busy="true"
                class="grid grid-cols-3 gap-4"
              >
                <Skeleton
                  v-for="n in 6"
                  :key="n"
                  class="h-24 w-full"
                  :class="activePanel === 'notes' && 'rounded-full'"
                />
              </div>
              <div
                v-else-if="panelState === 'error'"
                data-slot="mega-error"
                role="alert"
                class="flex flex-col items-start gap-3"
              >
                <p class="text-shop-muted text-sm">{{ t("megaMenu.error") }}</p>
                <button
                  type="button"
                  data-slot="mega-retry"
                  class="text-shop-ink text-sm underline"
                  @click="menuData.retry()"
                >
                  {{ t("megaMenu.retry") }}
                </button>
              </div>
              <p
                v-else-if="panelState === 'empty'"
                data-slot="mega-empty"
                class="text-shop-muted text-sm"
              >
                {{
                  t(
                    `megaMenu.empty${activePanel === "brands" ? "Brands" : activePanel === "notes" ? "Notes" : "Popular"}`,
                  )
                }}
              </p>
              <ul
                v-else-if="activePanel === 'brands'"
                class="grid grid-cols-4 gap-4"
              >
                <li v-for="brand in entries!.brands" :key="brand.id">
                  <NuxtLink
                    :to="routes.shopBrand(brand.id)"
                    class="border-shop-line hover:bg-shop-soft focus-visible:ring-shop-ring rounded-shop-card flex h-24 flex-col items-center justify-center gap-2 border p-2 text-center text-sm outline-none focus-visible:ring-2"
                    @click="isOpen = false"
                  >
                    <NuxtImg
                      v-if="brand.image"
                      :src="brand.image.url"
                      :alt="altOf(brand.image.alt, nameOf(brand.name))"
                      :width="brand.image.width"
                      :height="brand.image.height"
                      loading="lazy"
                      class="max-h-12 w-auto object-contain"
                    />
                    <span v-else class="font-medium">{{
                      nameOf(brand.name)
                    }}</span>
                  </NuxtLink>
                </li>
              </ul>
              <ul
                v-else-if="activePanel === 'notes'"
                class="grid grid-cols-5 gap-4"
              >
                <li v-for="note in entries!.notes" :key="note.id">
                  <NuxtLink
                    :to="routes.shopNote(note.id)"
                    class="hover:text-shop-ink focus-visible:ring-shop-ring flex flex-col items-center gap-2 rounded-md text-center text-sm outline-none focus-visible:ring-2"
                    @click="isOpen = false"
                  >
                    <NuxtImg
                      v-if="note.image"
                      :src="note.image.url"
                      :alt="altOf(note.image.alt, '')"
                      :width="note.image.width"
                      :height="note.image.height"
                      loading="lazy"
                      class="size-16 rounded-full object-cover"
                    />
                    <span>{{ nameOf(note.name) }}</span>
                  </NuxtLink>
                </li>
              </ul>
              <ul v-else class="grid grid-cols-3 gap-4">
                <li v-for="perfume in entries!.popular" :key="perfume.slug">
                  <NuxtLink
                    :to="routes.perfume(perfume.slug)"
                    class="focus-visible:ring-shop-ring flex flex-col gap-2 rounded-md text-sm outline-none focus-visible:ring-2"
                    @click="isOpen = false"
                  >
                    <NuxtImg
                      :src="perfume.image.url"
                      :alt="altOf(perfume.image.alt, nameOf(perfume.name))"
                      :width="perfume.image.width"
                      :height="perfume.image.height"
                      loading="lazy"
                      class="rounded-shop-card aspect-4/3 w-full object-cover"
                    />
                    <span class="font-medium">{{ nameOf(perfume.name) }}</span>
                    <span class="text-shop-muted">{{
                      t("megaMenu.fromPrice", {
                        price: formatToman(perfume.fromPriceToman, digits),
                      })
                    }}</span>
                    <span
                      v-if="perfume.unavailable"
                      class="text-shop-destructive text-xs"
                      >{{ t("megaMenu.unavailable") }}</span
                    >
                  </NuxtLink>
                </li>
              </ul>
            </div>
          </div>
        </NavigationMenuContent>
      </NavigationMenuItem>
    </NavigationMenuList>
  </NavigationMenu>
</template>
