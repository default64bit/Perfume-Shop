<script setup lang="ts">
import { formatToman } from "~~/shared/utils/mega-menu";
import ShopPriceRow from "~/components/shop/ShopPriceRow.vue";

// "Bottle size, in Toman" (shop-page spec "Bottle size selection"): one native radio group, so arrow
// keys and screen-reader semantics come from the platform. Chips from `lg`, rows below it. Sizes are
// dimmed and cannot be chosen for an unavailable perfume.
const props = defineProps<{
  sizes: { ml: number; priceToman: number; listPriceToman?: number }[];
  /** The winning Promotion's percentage, shared by every size of an all-products Promotion. */
  percentage?: number | null;
  disabled?: boolean;
  name: string;
}>();
const selected = defineModel<number | null>({ required: true });

const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
</script>

<template>
  <fieldset data-slot="perfume-sizes" class="m-0 flex min-w-0 flex-col gap-2 border-0 p-0" :disabled="disabled">
    <legend class="text-shop-muted mb-2 p-0 text-[13px] font-medium">{{ t("shop.perfume.sizes.label") }}</legend>
    <div class="flex flex-col gap-2 lg:flex-row lg:flex-wrap">
      <label
        v-for="size in sizes"
        :key="size.ml"
        data-slot="perfume-size"
        class="border-shop-line bg-shop-surface rounded-shop-card has-checked:border-shop-ink has-checked:bg-shop-soft has-focus-visible:ring-shop-ring relative flex cursor-pointer items-center justify-between gap-4 border px-4 py-3 text-sm has-focus-visible:ring-2 lg:flex-col lg:items-start lg:gap-0.5 lg:rounded-xl lg:px-4 lg:py-2.5"
        :class="disabled ? 'cursor-not-allowed opacity-50' : ''"
      >
        <input
          v-model="selected"
          type="radio"
          :name="`size-${props.name}`"
          :value="size.ml"
          :disabled="disabled"
          :aria-label="t('shop.perfume.sizes.optionLabel', { ml: formatToman(size.ml, digits), price: formatToman(size.priceToman, digits) })"
          class="absolute inset-0 size-full cursor-[inherit] appearance-none opacity-0"
        >
        <span class="text-shop-ink font-medium">{{ t("shop.perfume.sizes.option", { ml: formatToman(size.ml, digits) }) }}</span>
        <ShopPriceRow v-if="!disabled" class="text-shop-muted" :unit-toman="size.priceToman" :list-toman="size.listPriceToman ?? size.priceToman" :percentage="percentage" />
      </label>
    </div>
  </fieldset>
</template>
