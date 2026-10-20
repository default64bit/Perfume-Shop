<script setup lang="ts">
import { IconDots } from "@tabler/icons-vue";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

// The Actions dropdown of a Products row. Edit is the only action so far; Archive and Restore join it
// with the state actions. The caller shows this only when the admin may perform at least one action.
defineProps<{ name: string; canEdit: boolean }>();
const emit = defineEmits<{ edit: [] }>();
const { t } = useI18n();
</script>

<template>
  <DropdownMenu>
    <DropdownMenuTrigger as-child>
      <Button type="button" variant="ghost" size="icon-sm" :aria-label="t('admin.products.actions.open', { name })">
        <IconDots aria-hidden="true" />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end">
      <DropdownMenuItem v-if="canEdit" @select="emit('edit')">{{ t("admin.products.actions.edit") }}</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
