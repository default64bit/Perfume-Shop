<script setup lang="ts">
import { IconX } from "@tabler/icons-vue";
import type { FilterOptions } from "~~/shared/schemas/filter-options";
import type { ShopState } from "~~/shared/schemas/shop-query";
import type { ShopFilterGroup } from "~~/shared/utils/shop-filters";

// The removable chips of the active filters, under the phone toolbar (Figma `Shop / Filters / Mobile`
// 153:7969): "Men", "Cold", a note, "100,000–400,000 Toman", "Available only", then a trailing
// "Clear all" text button. Names of occasions, notes and brands come from the filter options; one that
// is not known yet (options still loading, or an id with no entity) shows no chip. There is no result
// count; the results' polite live region announces updates. Below `lg` only.
const props = defineProps<{ state: ShopState; options: FilterOptions | undefined }>();
const emit = defineEmits<{
  remove: [group: ShopFilterGroup, value: string];
  removePrice: [];
  removeAvailable: [];
  clear: [];
}>();

const { t } = useI18n();
const labels = useShopFilterLabels(
  () => props.state,
  () => props.options,
);
const chips = computed(() =>
  labels.value.map((entry) => ({
    key: entry.key,
    label: entry.label,
    remove: () => {
      if (entry.kind === "price") emit("removePrice");
      else if (entry.kind === "available") emit("removeAvailable");
      else emit("remove", entry.group!, entry.value!);
    },
  })),
);
</script>

<template>
  <ul v-if="chips.length > 0" data-slot="shop-active-filters" :aria-label="t('shop.catalog.mobile.activeLabel')" class="-mx-(--spacing-shop-page) flex gap-2 overflow-x-auto px-(--spacing-shop-page) pb-1 [scrollbar-width:thin]">
    <li v-for="chip in chips" :key="chip.key" class="shrink-0">
      <button
        type="button"
        data-slot="shop-active-chip"
        :aria-label="t('shop.catalog.mobile.removeFilter', { label: chip.label })"
        class="bg-shop-inverse border-shop-inverse text-shop-inverse-ink rounded-shop-pill focus-visible:ring-shop-ring ring-offset-shop-bg inline-flex items-center gap-1.5 border py-2 ps-3.5 pe-2.5 text-sm font-medium whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
        @click="chip.remove()"
      >
        <span aria-hidden="true">{{ chip.label }}</span>
        <IconX aria-hidden="true" class="size-4" />
      </button>
    </li>
    <li class="shrink-0">
      <button
        type="button"
        data-slot="shop-active-clear"
        class="text-shop-ink focus-visible:ring-shop-ring rounded-md px-2 py-2 text-sm font-medium whitespace-nowrap underline underline-offset-4 outline-none focus-visible:ring-2"
        @click="emit('clear')"
      >
        {{ t("shop.catalog.filters.clearAll") }}
      </button>
    </li>
  </ul>
</template>
