<script setup lang="ts">
import { IconDots } from "@tabler/icons-vue";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { AdminPromotionRow } from "~~/shared/schemas/admin-promotions";

// The Actions dropdown of a Promotion row (admin-promotions spec): Edit; Disable or Enable; Delete.
// Once an order line references the Promotion there is no Delete; Disable remains.
const props = defineProps<{ promotion: AdminPromotionRow }>();
const emit = defineEmits<{ edit: []; enable: []; disable: []; delete: [] }>();
const { t, locale } = useI18n();
const title = computed(() => (locale.value === "en" ? props.promotion.title.en || props.promotion.title.fa : props.promotion.title.fa || props.promotion.title.en));
</script>

<template>
  <DropdownMenu>
    <DropdownMenuTrigger as-child>
      <Button type="button" variant="ghost" size="icon-sm" :aria-label="t('admin.promotions.actions.open', { title })">
        <IconDots aria-hidden="true" />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end">
      <DropdownMenuItem @select="emit('edit')">{{ t("admin.promotions.actions.edit") }}</DropdownMenuItem>
      <DropdownMenuItem v-if="promotion.enabled" @select="emit('disable')">{{ t("admin.promotions.actions.disable") }}</DropdownMenuItem>
      <DropdownMenuItem v-else @select="emit('enable')">{{ t("admin.promotions.actions.enable") }}</DropdownMenuItem>
      <DropdownMenuItem v-if="!promotion.usedByOrders" variant="destructive" @select="emit('delete')">{{ t("admin.promotions.actions.delete") }}</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
