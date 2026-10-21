<script setup lang="ts">
import { IconAdjustmentsHorizontal, IconX } from "@tabler/icons-vue";
import type { FilterOptions } from "~~/shared/schemas/filter-options";
import type { ShopState } from "~~/shared/schemas/shop-query";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { activeGroupCount, type ShopFilterGroup } from "~~/shared/utils/shop-filters";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "~/components/ui/sheet";

// The phone filter drawer (Figma `Shop / Filters / Mobile Drawer` 153:8248): a modal bottom sheet on
// the project's Reka dialog behaviour (focus trap, Esc, scroll lock, focus back to the Filters
// button), restyled with storefront tokens. The same filter groups as the desktop rail sit in a
// scrolling body between a fixed title and a sticky footer; filters apply live, so the grid behind
// the scrim updates while it is open. "Show results" only closes it. Below `lg` only.
const props = defineProps<{
  state: ShopState;
  options: FilterOptions | undefined;
  status: "loading" | "error" | "ready";
  hasFilters: boolean;
}>();
const emit = defineEmits<{
  toggle: [group: ShopFilterGroup, value: string];
  available: [on: boolean];
  price: [range: [number, number], bounds: { min: number; max: number }];
  clear: [];
  retry: [];
}>();

const { t, locale } = useI18n();
const open = ref(false);
const count = computed(() => activeGroupCount(props.state));
const countText = computed(() => toLocaleDigits(String(count.value), locale.value === "en" ? "en" : "fa"));
</script>

<template>
  <Sheet v-model:open="open">
    <SheetTrigger as-child>
      <button
        data-slot="shop-filters-open"
        type="button"
        class="bg-shop-surface border-shop-line text-shop-ink hover:bg-shop-soft focus-visible:ring-shop-ring ring-offset-shop-bg rounded-shop-pill inline-flex items-center gap-2 border py-2.5 ps-4 pe-4 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
      >
        <IconAdjustmentsHorizontal aria-hidden="true" class="size-5" />
        <span>{{ t("shop.catalog.filters.label") }}</span>
        <template v-if="count > 0">
          <span
            data-slot="shop-filters-badge"
            class="bg-shop-inverse text-shop-inverse-ink grid min-w-5 place-items-center rounded-full px-1.5 text-xs leading-5"
          >{{ countText }}</span>
          <span class="sr-only">{{ t("shop.catalog.mobile.activeSuffix") }}</span>
        </template>
      </button>
    </SheetTrigger>

    <SheetContent
      side="bottom"
      :show-close-button="false"
      data-slot="shop-filter-drawer"
      class="bg-shop-surface text-shop-ink border-shop-line rounded-t-shop-panel max-h-[90dvh] gap-0 p-0 data-[side=bottom]:h-152"
    >
      <div aria-hidden="true" class="bg-shop-line mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full" />
      <header class="flex shrink-0 items-center justify-between px-4 pt-3 pb-3">
        <SheetTitle class="text-shop-ink text-lg font-semibold">{{ t("shop.catalog.filters.label") }}</SheetTitle>
        <SheetClose as-child>
          <button
            data-slot="shop-drawer-close"
            type="button"
            :aria-label="t('shop.catalog.mobile.close')"
            class="hover:bg-shop-soft focus-visible:ring-shop-ring grid size-9 place-items-center rounded-full outline-none focus-visible:ring-2"
          >
            <IconX aria-hidden="true" class="size-5" />
          </button>
        </SheetClose>
      </header>
      <SheetDescription class="sr-only">{{ t("shop.catalog.mobile.filtersHelp") }}</SheetDescription>

      <div data-slot="shop-drawer-body" class="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        <ShopFilterRail
          variant="drawer"
          :state="state"
          :options="options"
          :status="status"
          :has-filters="hasFilters"
          @toggle="(group, value) => emit('toggle', group, value)"
          @available="(on) => emit('available', on)"
          @price="(range, bounds) => emit('price', range, bounds)"
          @retry="emit('retry')"
        />
      </div>

      <footer class="border-shop-line bg-shop-surface flex shrink-0 items-center gap-3 border-t px-4 py-3">
        <button
          data-slot="shop-drawer-clear"
          type="button"
          :disabled="!hasFilters"
          class="text-shop-ink focus-visible:ring-shop-ring rounded-md px-2 py-2 text-sm font-medium underline underline-offset-4 outline-none focus-visible:ring-2 disabled:no-underline disabled:opacity-50"
          @click="emit('clear')"
        >
          {{ t("shop.catalog.filters.clearAll") }}
        </button>
        <SheetClose as-child>
          <ShopButton data-slot="shop-drawer-show" class="flex-1">{{ t("shop.catalog.mobile.showResults") }}</ShopButton>
        </SheetClose>
      </footer>
    </SheetContent>
  </Sheet>
</template>
