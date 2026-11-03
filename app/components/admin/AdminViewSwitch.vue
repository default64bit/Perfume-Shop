<script setup lang="ts">
import { IconLayoutGrid, IconTable } from "@tabler/icons-vue";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { AdminListView } from "./admin-list-view";

// The labelled "Table | Cards" switch at the end of an admin list's toolbar (admin-shell spec "Table and
// card views"). A single-choice toggle group: clicking the chosen view again keeps it chosen.
const view = defineModel<AdminListView>({ required: true });
const { t } = useI18n();

const choose = (next: unknown) => {
  if (next === "table" || next === "cards") view.value = next;
};
const selected = "data-[state=on]:bg-primary data-[state=on]:text-primary-foreground data-[state=on]:hover:bg-primary/90 data-[state=on]:hover:text-primary-foreground";
</script>

<template>
  <ToggleGroup
    type="single"
    variant="outline"
    data-slot="view-switch"
    class="ms-auto shrink-0"
    :aria-label="t('admin.listView.label')"
    :model-value="view"
    @update:model-value="choose"
  >
    <ToggleGroupItem value="table" :class="selected">
      <IconTable aria-hidden="true" />{{ t("admin.listView.table") }}
    </ToggleGroupItem>
    <ToggleGroupItem value="cards" :class="selected">
      <IconLayoutGrid aria-hidden="true" />{{ t("admin.listView.cards") }}
    </ToggleGroupItem>
  </ToggleGroup>
</template>
