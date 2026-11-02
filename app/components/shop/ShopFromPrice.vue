<script setup lang="ts">
import ShopPriceRow from "~/components/shop/ShopPriceRow.vue";

// "From" plus the shared price row: the lowest promoted price, the list price of the size that
// produced it struck through, and the "-N%" pill. The lead and the currency match the shop cards.
defineProps<{
  unitToman: number;
  listToman?: number;
  percentage?: number | null;
}>();

const { t } = useI18n();
</script>

<template>
  <span class="inline-flex flex-wrap items-baseline gap-x-1.5">
    <span>{{ `${t("shop.catalog.card.from")} ` }}</span>
    <ShopPriceRow :unit-toman="unitToman" :list-toman="listToman ?? unitToman" :percentage="percentage" with-currency />
  </span>
</template>
