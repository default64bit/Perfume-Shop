<script setup lang="ts">
import { IconX } from "@tabler/icons-vue";

// Said once when a shop link named a Promotion that is no longer available (unknown, disabled, scheduled
// or ended): the filter was removed and every perfume is shown. Dismissible; a polite status message.
const emit = defineEmits<{ dismiss: [] }>();
const { t } = useI18n();
</script>

<template>
  <div data-slot="shop-promotion-notice" role="status" class="bg-shop-soft border-shop-line text-shop-ink flex items-start gap-3 rounded-lg border px-4 py-3 text-sm">
    <p class="flex-1">{{ t("shop.catalog.promotion.unavailable") }}</p>
    <button
      type="button"
      data-slot="shop-promotion-notice-dismiss"
      :aria-label="t('shop.catalog.promotion.dismiss')"
      class="focus-visible:ring-shop-ring -m-1 shrink-0 rounded-md p-1 outline-none focus-visible:ring-2"
      @click="emit('dismiss')"
    >
      <IconX aria-hidden="true" class="size-4" />
    </button>
  </div>
</template>
