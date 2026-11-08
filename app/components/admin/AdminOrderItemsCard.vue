<script setup lang="ts">
import { IconPhotoOff } from "@tabler/icons-vue";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";
import type { AdminOrderLine } from "~~/shared/schemas/admin-order-detail";

// The order's snapshot lines (admin-orders spec "Order detail layout"): name in the admin's language, size,
// quantity, unit price and line total, with the snapshotted image or the fixed "Image unavailable" tile.
defineProps<{ items: AdminOrderLine[] }>();
const { t, locale, num, money } = useAdminOrderFormat();
const nameOf = (line: AdminOrderLine) => (locale.value === "en" ? line.perfumeNameEn : line.perfumeNameFa);
const failed = reactive(new Set<number>());
</script>

<template>
  <Card data-slot="items-card">
    <CardHeader><CardTitle><h2>{{ t("admin.orders.detail.items.title") }}</h2></CardTitle></CardHeader>
    <CardContent>
      <ul class="divide-y">
        <li v-for="(line, index) in items" :key="index" class="flex items-center gap-3 py-3 first:pt-0 last:pb-0" data-slot="order-line">
          <NuxtImg v-if="line.imageUrl && !failed.has(index)" :src="line.imageUrl" alt="" :width="56" :height="56" class="bg-muted size-14 shrink-0 rounded-md object-cover" loading="lazy" @error="failed.add(index)" />
          <div v-else class="bg-muted text-muted-foreground flex size-14 shrink-0 items-center justify-center rounded-md" role="img" :aria-label="t('admin.orders.detail.items.imageUnavailable')" data-slot="image-placeholder">
            <IconPhotoOff class="size-6" aria-hidden="true" />
          </div>
          <div class="grid min-w-0 flex-1 gap-0.5">
            <span class="truncate text-sm font-medium">{{ nameOf(line) }}</span>
            <span class="text-muted-foreground text-xs">
              {{ t("admin.orders.detail.items.size", { ml: num(line.sizeMl) }) }} · {{ t("admin.orders.detail.items.each", { price: money(line.unitPriceToman) }) }}
            </span>
          </div>
          <span class="text-sm tabular-nums" data-slot="line-quantity">{{ t("admin.orders.detail.items.quantity", { count: num(line.quantity) }) }}</span>
          <span class="w-28 text-end text-sm font-medium tabular-nums">{{ money(line.lineSubtotalToman) }}</span>
        </li>
      </ul>
    </CardContent>
  </Card>
</template>
