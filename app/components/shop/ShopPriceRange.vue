<script setup lang="ts">
import { IconCash } from "@tabler/icons-vue";
import { filterTitleClass, filterTitleIconClass } from "~/utils/filter-title";
import { formatToman } from "~~/shared/utils/mega-menu";
import { PRICE_STEP } from "~~/shared/utils/shop-filters";

// The filter rail's price control (Figma `Price range` 150:355): a two-knob slider over the data
// bounds, with the current low and high amounts below it. Knob moves show at once; the URL commit is
// reported once, 300 ms after the last move. A new `range` from the URL (Clear all, Back) replaces the
// knobs and drops a pending commit.
// `active`: a price limit is set, which colour codes the title (mint accent) like the other filter groups.
const props = defineProps<{ bounds: { min: number; max: number }; range: [number, number]; active?: boolean }>();
const emit = defineEmits<{ commit: [range: [number, number]] }>();

const DEBOUNCE_MS = 300;
const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const dir = computed(() => (locale.value === "en" ? "ltr" : "rtl"));
const amount = (value: number) => t("shop.catalog.filters.price.amount", { amount: formatToman(value, digits.value) });

const draft = ref<number[]>([...props.range]);
let timer: ReturnType<typeof setTimeout> | undefined;
const cancel = () => {
  clearTimeout(timer);
  timer = undefined;
};

watch(
  () => props.range,
  (range) => {
    cancel();
    draft.value = [...range];
  },
);
function moved(values: number[] | undefined) {
  if (!values || values.length !== 2) return;
  draft.value = values;
  cancel();
  timer = setTimeout(() => {
    timer = undefined;
    emit("commit", [draft.value[0]!, draft.value[1]!]);
  }, DEBOUNCE_MS);
}
onBeforeUnmount(cancel);
</script>

<template>
  <div data-slot="shop-price" class="flex flex-col gap-3">
    <p data-slot="price-title" :class="filterTitleClass(!!active, 'text-shop-accent-mint')" :data-active="active || undefined"><IconCash aria-hidden="true" :class="filterTitleIconClass(!!active)" />{{ t("shop.catalog.filters.price.title") }}</p>
    <ShopSlider
      :model-value="draft"
      :min="bounds.min"
      :max="bounds.max"
      :step="PRICE_STEP"
      :dir="dir"
      :labels="[t('shop.catalog.filters.price.min'), t('shop.catalog.filters.price.max')]"
      :value-texts="[amount(draft[0]!), amount(draft[1]!)]"
      @update:model-value="moved"
    />
    <div class="text-shop-ink flex justify-between text-[13px] font-medium">
      <span data-slot="shop-price-low">{{ amount(draft[0]!) }}</span>
      <span data-slot="shop-price-high">{{ amount(draft[1]!) }}</span>
    </div>
  </div>
</template>
