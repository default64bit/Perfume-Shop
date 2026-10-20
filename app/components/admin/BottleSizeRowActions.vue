<script setup lang="ts">
import { IconDots } from "@tabler/icons-vue";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { AdminBottleSizeRow } from "~~/shared/schemas/admin-bottle-sizes";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";

// The Actions dropdown of a size row (admin-bottle-sizes spec). Enable is offered on a disabled size
// and is disabled, with the reason as a tooltip and as its accessible description, while published
// perfumes still lack the price; the server still decides. Disable is offered on an enabled size.
const props = defineProps<{ size: AdminBottleSizeRow }>();
const emit = defineEmits<{ enable: []; disable: [] }>();

const { t, locale } = useI18n();
const digits = (value: number) => toLocaleDigits(String(value), locale.value === "en" ? "en" : "fa");
const blocking = computed(() => props.size.coverage.publishedTotal - props.size.coverage.publishedPriced);
const blockedReason = computed(() => t("admin.bottleSizes.actions.enableBlocked", { count: digits(blocking.value) }, blocking.value));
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
        <Tooltip v-if="blocking > 0">
          <TooltipTrigger as-child>
            <span class="block" data-slot="enable-blocked">
              <DropdownMenuItem disabled :aria-description="blockedReason">{{ t("admin.bottleSizes.actions.enable") }}</DropdownMenuItem>
            </span>
          </TooltipTrigger>
          <TooltipContent>{{ blockedReason }}</TooltipContent>
        </Tooltip>
        <DropdownMenuItem v-else @select="emit('enable')">{{ t("admin.bottleSizes.actions.enable") }}</DropdownMenuItem>
      </template>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
