<script setup lang="ts">
import { IconDots } from "@tabler/icons-vue";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

// The Actions dropdown of a Products row: Edit, Archive (draft and published rows) and Restore
// (archived rows). The caller shows this only when the admin may perform at least one action.
const props = defineProps<{ name: string; status: "draft" | "published" | "archived"; canEdit: boolean; canArchive: boolean }>();
const emit = defineEmits<{ edit: []; archive: []; restore: [] }>();
const { t } = useI18n();
const archivable = computed(() => props.canArchive && props.status !== "archived");
const restorable = computed(() => props.canArchive && props.status === "archived");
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
      <DropdownMenuItem v-if="archivable" variant="destructive" @select="emit('archive')">{{ t("admin.products.actions.archive") }}</DropdownMenuItem>
      <DropdownMenuItem v-if="restorable" @select="emit('restore')">{{ t("admin.products.actions.restore") }}</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
