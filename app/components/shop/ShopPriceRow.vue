<script setup lang="ts">
import { formatToman } from "~~/shared/utils/mega-menu";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";

// One price: the amount the shopper pays. When a Promotion applies, the list price is struck and a
// small "-N%" pill sits beside it. The pill is isolated left-to-right so the minus does not flip in
// Persian. `withCurrency` adds تومان / Toman; the bottle-size row leaves the unit to its legend.
const props = defineProps<{
  unitToman: number;
  listToman?: number;
  percentage?: number | null;
  withCurrency?: boolean;
}>();

const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const deal = computed(() => props.percentage != null && props.listToman != null && props.listToman !== props.unitToman);
const amount = (value: number) => {
  const price = formatToman(value, digits.value);
  return props.withCurrency ? t("shop.price.amount", { price }) : price;
};
</script>

<template>
  <span v-if="!deal" class="tabular-nums">{{ amount(unitToman) }}</span>
  <span v-else data-slot="promoted-price" class="inline-flex flex-wrap items-baseline gap-x-1.5">
    <span class="text-shop-ink font-semibold tabular-nums">{{ amount(unitToman) }}</span>
    <span data-slot="list-price" class="text-shop-muted font-normal line-through tabular-nums">{{ amount(listToman!) }}</span>
    <bdi dir="ltr" data-slot="promotion-pill" class="bg-shop-tint-rose text-shop-destructive rounded-shop-pill px-1.5 py-0.5 text-[11px] leading-4 font-medium">-{{ toLocaleDigits(String(percentage), digits) }}%</bdi>
  </span>
</template>
