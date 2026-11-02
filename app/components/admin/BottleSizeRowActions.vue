<script setup lang="ts">
import { IconDots } from "@tabler/icons-vue";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { AdminBottleSizeRow } from "~~/shared/schemas/admin-bottle-sizes";
import { localizedPath } from "~~/shared/utils/locale-path";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";

// The Actions dropdown of a size row (admin-bottle-sizes spec). Enable is offered on a disabled size
// and is disabled, with the reason as a tooltip and as its accessible description, while published
// perfumes still lack the price; the server still decides. Disable is offered on an enabled size.
// Delete is offered on a disabled size, and is disabled with the usage as its reason while any perfume
// price or order line references the size. Set prices opens the price panel of a disabled size; it is
// offered only to an admin who may also manage product prices.
const props = defineProps<{ size: AdminBottleSizeRow; canSetPrices?: boolean }>();
const emit = defineEmits<{ enable: []; disable: []; delete: [] }>();

const { t, locale } = useI18n();
const pricesPath = computed(() => localizedPath(`/admin/bottle-sizes/${props.size.id}/prices`, locale.value === "en" ? "en" : "fa"));
const digits = (value: number) => toLocaleDigits(String(value), locale.value === "en" ? "en" : "fa");
const blocking = computed(() => props.size.coverage.publishedTotal - props.size.coverage.publishedPriced);
const blockedReason = computed(() => t("admin.bottleSizes.actions.enableBlocked", { count: digits(blocking.value) }, blocking.value));
const usedBy = computed(() => {
  const { prices, orderLines } = props.size.usage;
  const parts = [
    ...(prices > 0 ? [t("admin.bottleSizes.actions.usedPrices", { count: digits(prices) }, prices)] : []),
    ...(orderLines > 0 ? [t("admin.bottleSizes.actions.usedOrderLines", { count: digits(orderLines) }, orderLines)] : []),
  ];
  return t("admin.bottleSizes.actions.usedBy", { usage: parts.length === 2 ? t("admin.bottleSizes.actions.usedAnd", { first: parts[0], second: parts[1] }) : (parts[0] ?? "") });
});
const inUse = computed(() => props.size.usage.prices > 0 || props.size.usage.orderLines > 0);
const label = computed(() => t("admin.bottleSizes.sizeLabel", { ml: digits(props.size.sizeMl) }));
</script>

<template>
  <DropdownMenu>
    <DropdownMenuTrigger as-child>
      <Button type="button" variant="ghost" size="icon-sm" :aria-label="t('admin.bottleSizes.actions.open', { size: label })">
        <IconDots aria-hidden="true" />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end">
      <template v-if="size.enabled">
        <DropdownMenuItem @select="emit('disable')">{{ t("admin.bottleSizes.actions.disable") }}</DropdownMenuItem>
      </template>
      <template v-else>
        <DropdownMenuItem v-if="canSetPrices" as-child>
          <NuxtLink :to="pricesPath">{{ t("admin.bottleSizes.actions.setPrices") }}</NuxtLink>
        </DropdownMenuItem>
        <Tooltip v-if="blocking > 0">
          <TooltipTrigger as-child>
            <span class="block" data-slot="enable-blocked">
              <DropdownMenuItem disabled :aria-description="blockedReason">{{ t("admin.bottleSizes.actions.enable") }}</DropdownMenuItem>
            </span>
          </TooltipTrigger>
          <TooltipContent>{{ blockedReason }}</TooltipContent>
        </Tooltip>
        <DropdownMenuItem v-else @select="emit('enable')">{{ t("admin.bottleSizes.actions.enable") }}</DropdownMenuItem>
        <Tooltip v-if="inUse">
          <TooltipTrigger as-child>
            <span class="block" data-slot="delete-blocked">
              <DropdownMenuItem disabled :aria-description="usedBy">{{ t("admin.bottleSizes.actions.delete") }}</DropdownMenuItem>
            </span>
          </TooltipTrigger>
          <TooltipContent>{{ usedBy }}</TooltipContent>
        </Tooltip>
        <DropdownMenuItem v-else variant="destructive" @select="emit('delete')">{{ t("admin.bottleSizes.actions.delete") }}</DropdownMenuItem>
      </template>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
