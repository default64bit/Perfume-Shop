<script setup lang="ts">
import { IconAlertTriangle } from "@tabler/icons-vue";
import { localizedPath } from "~~/shared/utils/locale-path";

// The warning shown while delivery is unconfigured (admin-shop-settings spec): checkout cannot open
// until the fee and the free-delivery threshold are set. `link` adds the way to Shop settings; the
// settings page itself and an admin without `view-shop-settings` show it without one.
defineProps<{ link?: boolean }>();
const { t, locale } = useI18n();
const settingsPath = computed(() => localizedPath("/admin/shop-settings", locale.value === "en" ? "en" : "fa"));
</script>

<template>
  <div role="alert" data-slot="checkout-closed-alert" class="flex items-start gap-3 rounded-lg border border-amber-500/50 bg-amber-50 p-3 text-sm text-amber-950 dark:bg-amber-950/30 dark:text-amber-100">
    <IconAlertTriangle class="mt-0.5 size-5 shrink-0" aria-hidden="true" />
    <p>
      {{ t("admin.shopSettings.closedAlert") }}
      <NuxtLink v-if="link" :to="settingsPath" class="font-medium underline underline-offset-4">{{ t("admin.shopSettings.closedAlertLink") }}</NuxtLink>
    </p>
  </div>
</template>
