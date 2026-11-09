<script setup lang="ts">
import { IconCalendarEvent, IconCircleCheck, IconFlask, IconGenderBigender, IconTag, IconTemperature, IconX } from "@tabler/icons-vue";
import type { FilterOptions } from "~~/shared/schemas/filter-options";
import type { MenuEntry } from "~~/shared/schemas/catalog-menu";
import { SHOP_GENDERS, SHOP_TEMPERATURES, type ShopState } from "~~/shared/schemas/shop-query";
import { priceRangeOf, sliderBoundsOf, type ShopFilterGroup } from "~~/shared/utils/shop-filters";
import { filterTitleClass, filterTitleIconClass } from "~/utils/filter-title";

// The desktop filter panel (Figma `Shop filters` 152:7931, 300 px): Category, Temperature, Occasion,
// Notes, Brands, Price and the Available-only switch. Every group is multi-select (OR inside a group,
// AND across groups); a selected control is shown in the inverse fill and exposes `aria-pressed`.
// Presentational: the page owns the URL and answers the events. Clear all shows whenever anything is
// active. Below `lg` the rail is hidden and the same groups appear in the filter drawer (`variant`
// "drawer": no frame, full width, and no Clear all, which the drawer footer provides).
const props = withDefaults(defineProps<{
  state: ShopState;
  options: FilterOptions | undefined;
  /** The options request: pending, failed, or settled. */
  status: "loading" | "error" | "ready";
  hasFilters: boolean;
  variant?: "rail" | "drawer";
}>(), { variant: "rail" });
const emit = defineEmits<{
  toggle: [group: ShopFilterGroup, value: string];
  available: [on: boolean];
  price: [range: [number, number], bounds: { min: number; max: number }];
  clear: [];
  retry: [];
}>();

const { t, locale } = useI18n();
// Group ids are unique per instance: the drawer can be open while the (hidden) rail is in the DOM.
const uid = useId();
// The desktop rail keeps stable ids; the drawer's are per instance.
const idFor = (name: string) => (props.variant === "rail" ? (name.startsWith("available") ? `shop-${name}` : `shop-filter-${name}`) : `${uid}-${name}`);
const nameOf = (name: { fa: string; en: string }) => (locale.value === "en" ? name.en || name.fa : name.fa || name.en);
const altOf = (alt: { fa: string; en: string }) => (locale.value === "en" ? alt.en : alt.fa);
const initialOf = (name: { fa: string; en: string }) => [...nameOf(name)][0] ?? "";

const chipBase = "rounded-shop-pill focus-visible:ring-shop-ring ring-offset-shop-bg inline-flex shrink-0 items-center border text-sm font-medium whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-offset-2";
const chipTone = (selected: boolean) => (selected ? "bg-shop-inverse border-shop-inverse text-shop-inverse-ink" : "bg-shop-surface border-shop-line text-shop-ink hover:bg-shop-soft");

const genders = computed(() => SHOP_GENDERS.map((value) => ({ value, label: t(`shop.catalog.filters.category.${value}`) })));
const temperatures = computed(() => SHOP_TEMPERATURES.map((value) => ({ value, label: t(`shop.catalog.filters.temperature.${value}`) })));
const slider = computed(() => (props.options ? sliderBoundsOf(props.options.priceBounds) : null));
const range = computed(() => (slider.value ? priceRangeOf(props.state, slider.value) : null));
const isNote = (entry: MenuEntry) => props.state.note.includes(entry.id);
// Each group's title is colour coded: while the group has a selection its title and icon take the
// group's own accent, so active groups stand out.
const GROUP_ACCENTS = {
  category: "text-shop-accent-lavender",
  temperature: "text-shop-accent-rose",
  occasion: "text-shop-accent-sage",
  notes: "text-shop-accent-amber",
  brands: "text-shop-accent-sky",
  available: "text-shop-accent-peach",
} as const;
const active = computed(() => ({
  category: props.state.gender.length > 0,
  temperature: props.state.temperature.length > 0,
  occasion: props.state.occasion.length > 0,
  notes: props.state.note.length > 0,
  brands: props.state.brand.length > 0,
  available: props.state.available,
}));
const titleClass = (group: keyof typeof GROUP_ACCENTS) => filterTitleClass(active.value[group], GROUP_ACCENTS[group]);
const iconClass = (group: keyof typeof GROUP_ACCENTS) => filterTitleIconClass(active.value[group]);

// Clear all removes itself: focus moves to the panel so keyboard and screen-reader users are not dropped.
const panel = ref<HTMLElement | null>(null);
function clear() {
  emit("clear");
  void nextTick(() => panel.value?.focus());
}
</script>

<template>
  <aside ref="panel" data-slot="shop-filters" tabindex="-1" :aria-label="t('shop.catalog.filters.label')" class="outline-none" :class="variant === 'rail' ? 'hidden lg:block' : ''">
    <div :class="variant === 'rail' ? 'bg-shop-surface border-shop-line rounded-shop-panel w-75 border px-4 py-5' : 'w-full'" class="flex flex-col gap-4">
      <button
        v-if="hasFilters && variant === 'rail'"
        data-slot="shop-filters-clear"
        type="button"
        class="text-shop-ink focus-visible:ring-shop-ring ring-offset-shop-bg -mb-1 inline-flex items-center gap-1.5 self-start rounded-md text-sm font-medium underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
        @click="clear"
      >
        <IconX aria-hidden="true" class="size-4" />
        {{ t("shop.catalog.filters.clearAll") }}
      </button>

      <section role="group" :aria-labelledby="idFor('category')" class="flex flex-col gap-4">
        <p :id="idFor('category')" :class="titleClass('category')" :data-active="active.category || undefined"><IconGenderBigender aria-hidden="true" :class="iconClass('category')" />{{ t("shop.catalog.filters.category.title") }}</p>
        <div class="flex flex-wrap gap-2">
          <button
            v-for="entry in genders"
            :key="entry.value"
            type="button"
            data-slot="shop-chip"
            :aria-pressed="state.gender.includes(entry.value)"
            :class="[chipBase, chipTone(state.gender.includes(entry.value)), 'px-4 py-2.5']"
            @click="emit('toggle', 'gender', entry.value)"
          >
            {{ entry.label }}
          </button>
        </div>
      </section>

      <section role="group" :aria-labelledby="idFor('temperature')" class="flex flex-col gap-4">
        <p :id="idFor('temperature')" :class="titleClass('temperature')" :data-active="active.temperature || undefined"><IconTemperature aria-hidden="true" :class="iconClass('temperature')" />{{ t("shop.catalog.filters.temperature.title") }}</p>
        <div class="flex flex-wrap gap-2">
          <button
            v-for="entry in temperatures"
            :key="entry.value"
            type="button"
            data-slot="shop-chip"
            :aria-pressed="state.temperature.includes(entry.value)"
            :class="[chipBase, chipTone(state.temperature.includes(entry.value)), 'px-4 py-2.5']"
            @click="emit('toggle', 'temperature', entry.value)"
          >
            {{ entry.label }}
          </button>
        </div>
      </section>

      <template v-if="status === 'ready' && options">
        <section v-if="options.occasions.length" role="group" :aria-labelledby="idFor('occasion')" class="flex flex-col gap-4">
          <p :id="idFor('occasion')" :class="titleClass('occasion')" :data-active="active.occasion || undefined"><IconCalendarEvent aria-hidden="true" :class="iconClass('occasion')" />{{ t("shop.catalog.filters.occasion") }}</p>
          <div class="flex flex-wrap gap-2">
            <button
              v-for="occasion in options.occasions"
              :key="occasion.id"
              type="button"
              data-slot="shop-chip"
              :aria-pressed="state.occasion.includes(occasion.id)"
              :title="nameOf(occasion.name)"
              :class="[chipBase, chipTone(state.occasion.includes(occasion.id)), 'max-w-full px-4 py-2.5']"
              @click="emit('toggle', 'occasion', occasion.id)"
            >
              <span dir="auto" class="truncate">{{ nameOf(occasion.name) }}</span>
            </button>
          </div>
        </section>

        <section v-if="options.notes.length" role="group" :aria-labelledby="idFor('notes')" class="flex flex-col gap-4">
          <p :id="idFor('notes')" :class="titleClass('notes')" :data-active="active.notes || undefined"><IconFlask aria-hidden="true" :class="iconClass('notes')" />{{ t("shop.catalog.filters.notes") }}</p>
          <ShopFilterCarousel data-slot="shop-notes-row" :items="options.notes" :item-key="(note) => note.id" :label="t('shop.catalog.filters.notes')">
            <template #default="{ item: note }">
              <button
                type="button"
                data-slot="shop-note"
                :aria-pressed="isNote(note)"
                :title="nameOf(note.name)"
                :class="[chipBase, chipTone(isNote(note)), 'gap-2.5 py-2 ps-2 pe-3.5']"
                @click="emit('toggle', 'note', note.id)"
              >
                <NuxtImg
                  v-if="note.image"
                  :src="note.image.url"
                  :alt="altOf(note.image.alt)"
                  :width="28"
                  :height="28"
                  loading="lazy"
                  class="size-7 shrink-0 rounded-full object-cover"
                />
                <span v-else data-slot="note-swatch" aria-hidden="true" class="bg-shop-soft text-shop-ink grid size-7 shrink-0 place-items-center rounded-full text-xs">{{ initialOf(note.name) }}</span>
                <!-- A long name is cut with an ellipsis; the full name stays in the title and the accessible name. -->
                <span dir="auto" class="max-w-32 truncate">{{ nameOf(note.name) }}</span>
              </button>
            </template>
          </ShopFilterCarousel>
        </section>

        <section v-if="options.brands.length" role="group" :aria-labelledby="idFor('brands')" class="flex flex-col gap-4">
          <p :id="idFor('brands')" :class="titleClass('brands')" :data-active="active.brands || undefined"><IconTag aria-hidden="true" :class="iconClass('brands')" />{{ t("shop.catalog.filters.brands") }}</p>
          <ShopFilterCarousel data-slot="shop-brands-row" :items="options.brands" :item-key="(brand) => brand.id" :label="t('shop.catalog.filters.brands')">
            <template #default="{ item: brand }">
              <button
                type="button"
                data-slot="shop-brand"
                :aria-pressed="state.brand.includes(brand.id)"
                :title="nameOf(brand.name)"
                :class="[
                  'rounded-shop-card focus-visible:ring-shop-ring ring-offset-shop-bg flex h-full w-30 shrink-0 flex-col items-center justify-center gap-2 border px-3 pt-3.5 pb-3 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-offset-2',
                  chipTone(state.brand.includes(brand.id)),
                ]"
                @click="emit('toggle', 'brand', brand.id)"
              >
                <!-- The logo sits on a light plate so a dark logo stays legible on the inverse fill and in dark mode (inferred; not drawn). -->
                <span v-if="brand.image" class="grid h-9 w-24 place-items-center rounded-md bg-white">
                  <NuxtImg :src="brand.image.url" alt="" :width="brand.image.width" :height="brand.image.height" loading="lazy" sizes="96px" class="max-h-9 w-auto max-w-24 object-contain" />
                </span>
                <!-- Without a logo the name gets two lines; a longer one (or one long word) ends in an ellipsis. -->
                <span v-else data-slot="brand-text" class="grid h-9 w-24 place-items-center text-center text-sm leading-[1.125rem]"><span dir="auto" class="line-clamp-2 w-full [overflow-wrap:anywhere]">{{ nameOf(brand.name) }}</span></span>
                <span v-if="brand.image" dir="auto" class="max-w-24 truncate">{{ nameOf(brand.name) }}</span>
              </button>
            </template>
          </ShopFilterCarousel>
        </section>

        <ShopPriceRange v-if="slider && range" :bounds="slider" :range="range" :active="state.priceMin !== undefined || state.priceMax !== undefined" @commit="(next) => emit('price', next, slider!)" />
      </template>

      <div v-else-if="status === 'error'" data-slot="shop-filters-error" role="alert" class="text-shop-muted flex flex-col items-start gap-2 text-sm">
        <p>{{ t("shop.catalog.filters.error") }}</p>
        <button type="button" class="text-shop-ink focus-visible:ring-shop-ring rounded-md font-medium underline underline-offset-4 outline-none focus-visible:ring-2" @click="emit('retry')">{{ t("shop.catalog.list.retry") }}</button>
      </div>
      <div v-else data-slot="shop-filters-loading" aria-hidden="true" class="flex animate-pulse flex-col gap-4 motion-reduce:animate-none">
        <div class="bg-shop-soft h-4 w-1/3 rounded-full" />
        <div class="bg-shop-soft h-12 rounded-full" />
        <div class="bg-shop-soft h-20 rounded-shop-card" />
      </div>

      <div data-slot="shop-available" class="flex items-center justify-between gap-3">
        <div class="flex min-w-0 flex-col gap-0.5">
          <p :id="idFor('available-label')" :class="titleClass('available')" :data-active="active.available || undefined"><IconCircleCheck aria-hidden="true" :class="iconClass('available')" />{{ t("shop.catalog.filters.available.title") }}</p>
          <p :id="idFor('available-help')" class="text-shop-muted text-xs">{{ t(state.available ? "shop.catalog.filters.available.on" : "shop.catalog.filters.available.off") }}</p>
        </div>
        <ShopSwitch :model-value="state.available" :aria-labelledby="idFor('available-label')" :aria-describedby="idFor('available-help')" @update:model-value="(on) => emit('available', on)" />
      </div>
    </div>
  </aside>
</template>
