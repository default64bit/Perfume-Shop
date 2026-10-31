<script setup lang="ts">
import { IconX } from "@tabler/icons-vue";

// The clearable "Promotion: <title>" chip of a shop opened on one Promotion (promotions spec "Catalog
// prices, filter, and cursor"). The title is in the shopper's language. The filter panel has no Promotion
// control, so this chip and Clear all are the only ways to remove it. Shown at every width.
const props = defineProps<{ title: { fa: string; en: string } }>();
const emit = defineEmits<{ remove: [] }>();
const { t, locale } = useI18n();
const label = computed(() => t("shop.catalog.promotion.chip", { title: locale.value === "en" ? props.title.en || props.title.fa : props.title.fa || props.title.en }));
</script>

<template>
  <div data-slot="shop-promotion-filter" class="flex">
    <button
      type="button"
      data-slot="shop-promotion-chip"
      :aria-label="t('shop.catalog.mobile.removeFilter', { label })"
      class="bg-shop-inverse border-shop-inverse text-shop-inverse-ink rounded-shop-pill focus-visible:ring-shop-ring ring-offset-shop-bg inline-flex max-w-full items-center gap-1.5 border py-2 ps-3.5 pe-2.5 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
      @click="emit('remove')"
    >
      <span aria-hidden="true" class="truncate">{{ label }}</span>
      <IconX aria-hidden="true" class="size-4 shrink-0" />
    </button>
  </div>
</template>
