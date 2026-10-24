<script setup lang="ts">
import { IconDots } from "@tabler/icons-vue";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { AdminDiscountRow } from "~~/shared/schemas/admin-discounts";

// The Actions dropdown of a code row (admin-discounts spec): Edit; Disable or Enable; Delete, offered
// only for a code that was never used (a used one is disabled instead).
const props = defineProps<{ discount: AdminDiscountRow }>();
const emit = defineEmits<{ edit: []; enable: []; disable: []; delete: [] }>();
const { t } = useI18n();
</script>

<template>
  <DropdownMenu>
    <DropdownMenuTrigger as-child>
      <Button type="button" variant="ghost" size="icon-sm" :aria-label="t('admin.discounts.actions.open', { code: props.discount.code })">
        <IconDots aria-hidden="true" />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end">
      <DropdownMenuItem @select="emit('edit')">{{ t("admin.discounts.actions.edit") }}</DropdownMenuItem>
      <DropdownMenuItem v-if="discount.enabled" @select="emit('disable')">{{ t("admin.discounts.actions.disable") }}</DropdownMenuItem>
      <DropdownMenuItem v-else @select="emit('enable')">{{ t("admin.discounts.actions.enable") }}</DropdownMenuItem>
      <DropdownMenuItem v-if="!discount.used" variant="destructive" @select="emit('delete')">{{ t("admin.discounts.actions.delete") }}</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
