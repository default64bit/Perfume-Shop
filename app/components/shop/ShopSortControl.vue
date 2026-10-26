<script setup lang="ts">
import { IconChevronDown } from "@tabler/icons-vue";
import { SHOP_SORTS, type ShopSort } from "~~/shared/schemas/shop-query";
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "~/components/ui/dropdown-menu";

// The desktop sort control (Figma `Sort control` 153:7861 and `Sort menu` 153:7865): a pill showing
// the current sort that opens a single-choice menu. The menu is the shared dropdown primitive
// (radio items, arrow-key navigation, Esc, focus return) restyled with storefront tokens. The Figma
// menu draws six rows; the spec adds Popular and calls Most seller "Best seller".
defineProps<{ sort: ShopSort }>();
const emit = defineEmits<{ change: [sort: ShopSort] }>();
const { t } = useI18n();
const ORDER: readonly ShopSort[] = ["suggested", "popular", "bestseller", "cheapest", "expensive", "newest", "oldest"];
const label = (sort: ShopSort) => t(`shop.catalog.sort.${sort}`);
const isSort = (value: unknown): value is ShopSort => typeof value === "string" && (SHOP_SORTS as readonly string[]).includes(value);
</script>

<template>
  <DropdownMenu :modal="false">
    <DropdownMenuTrigger as-child>
      <button
        data-slot="shop-sort"
        type="button"
        :aria-label="`${t('shop.catalog.sort.label')}: ${label(sort)}`"
        class="bg-shop-surface border-shop-line text-shop-ink hover:bg-shop-soft focus-visible:ring-shop-ring ring-offset-shop-bg rounded-shop-pill inline-flex items-center gap-2 border py-2.5 ps-4 pe-3.5 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
      >
        <span>{{ label(sort) }}</span>
        <IconChevronDown aria-hidden="true" class="size-5" />
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuContent
      align="start"
      :side-offset="8"
      class="bg-shop-popover text-shop-popover-foreground border-shop-line rounded-shop-card flex w-auto min-w-48 flex-col gap-0.5 border p-0 py-2 shadow-[0_12px_28px_rgb(0_0_0/0.12)] ring-0"
    >
      <DropdownMenuRadioGroup :model-value="sort" @update:model-value="(value) => isSort(value) && emit('change', value)">
        <DropdownMenuRadioItem
          v-for="option in ORDER"
          :key="option"
          :value="option"
          :data-slot="`shop-sort-${option}`"
          class="focus:bg-shop-soft focus:text-shop-ink data-[state=checked]:bg-shop-soft rounded-none px-3.5 py-2 text-sm font-normal data-[state=checked]:font-semibold"
        >
          {{ label(option) }}
          <template #indicator-icon><span /></template>
        </DropdownMenuRadioItem>
      </DropdownMenuRadioGroup>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
