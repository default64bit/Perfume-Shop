<script setup lang="ts">
import { IconLayoutGrid, IconLayoutKanban, IconTable } from "@tabler/icons-vue";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { AdminListView } from "./admin-list-view";

// The labelled "Table | Cards" switch at the end of an admin list's toolbar (admin-shell spec "Table and
// card views"); Orders passes `alternate="board"` for "Table | Board". A single-choice toggle group: clicking
// the chosen view again keeps it chosen.
const props = withDefaults(defineProps<{ alternate?: Exclude<AdminListView, "table"> }>(), { alternate: "cards" });
const view = defineModel<AdminListView>({ required: true });
const { t } = useI18n();

const choose = (next: unknown) => {
  if (next === "table" || next === props.alternate) view.value = next as AdminListView;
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
    <ToggleGroupItem :value="alternate" :class="selected">
      <IconLayoutKanban v-if="alternate === 'board'" aria-hidden="true" /><IconLayoutGrid v-else aria-hidden="true" />{{ t(`admin.listView.${alternate}`) }}
    </ToggleGroupItem>
  </ToggleGroup>
</template>
