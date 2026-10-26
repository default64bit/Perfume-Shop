<script setup lang="ts">
import { useDebounceFn } from "@vueuse/core";
import { useQueryClient } from "@tanstack/vue-query";
import { Button } from "@/components/ui/button";
import AdminSearchInput from "~/components/admin/AdminSearchInput.vue";
import BrandFormDialog from "~/components/admin/BrandFormDialog.vue";
import OccasionFormDialog from "~/components/admin/OccasionFormDialog.vue";
import ScentNoteFormDialog from "~/components/admin/ScentNoteFormDialog.vue";
import { adminOptionsKey, useAdminOptions, type AdminOption, type OptionKind } from "~/composables/admin/useAdminOptions";
import { cn } from "@/lib/utils";

/**
 * Toggle chips over the read-only options of one record type (brands, scent notes, occasions) for
 * the product form. When there are none it says so; an admin who may manage that record type also
 * gets "New ..." which opens the shared create dialog and selects what it creates, without touching
 * the rest of the form.
 */
const props = defineProps<{ kind: OptionKind; multiple?: boolean; canCreate?: boolean; disabled?: boolean }>();
const model = defineModel<string | string[] | null>({ required: true });

const { t, locale } = useI18n();
const queryClient = useQueryClient();
const ns = { brands: "brand", "scent-notes": "notes", occasions: "occasions" }[props.kind];
const search = ref("");
const debounced = ref("");
const applySearch = useDebounceFn((value: string) => (debounced.value = value.trim()), 250);
watch(search, (value) => applySearch(value));

const options = useAdminOptions(props.kind, computed(() => ({ q: debounced.value, limit: 50 })));
const selectedIds = computed(() => (Array.isArray(model.value) ? model.value : model.value ? [model.value] : []));
const selected = useAdminOptions(props.kind, computed(() => ({ ids: selectedIds.value })));

const label = (option: AdminOption) => (locale.value === "fa" && option.nameFa ? option.nameFa : option.nameEn);
// Selected records first (so a selection is always visible), then the rest of the matches.
const items = computed<AdminOption[]>(() => {
  const chosen = (selected.data.value?.items ?? []).filter((item) => selectedIds.value.includes(item.id));
  const rest = (options.data.value?.items ?? []).filter((item) => !selectedIds.value.includes(item.id));
  return [...chosen, ...rest];
});
const showSearch = computed(() => Boolean(debounced.value) || (options.data.value?.items.length ?? 0) >= 15);
const isEmpty = computed(() => Boolean(options.data.value) && !debounced.value && options.data.value!.items.length === 0 && selectedIds.value.length === 0);

function toggle(id: string) {
  if (props.multiple) {
    const current = selectedIds.value;
    model.value = current.includes(id) ? current.filter((existing) => existing !== id) : [...current, id];
  } else {
    model.value = id;
  }
}
const chip = (on: boolean) => cn("rounded-full border px-3 py-1 text-sm transition-colors disabled:opacity-50", on ? "bg-primary text-primary-foreground border-primary" : "hover:bg-muted");

const dialogOpen = ref(false);
async function created(record: { id: string }) {
  await queryClient.invalidateQueries({ queryKey: adminOptionsKey(props.kind) });
  toggle(record.id);
}
</script>

<template>
  <div class="grid gap-3">
    <AdminSearchInput v-if="showSearch" v-model="search" :disabled="disabled" class="max-w-xs" :aria-label="t('admin.products.form.classification.search')" :placeholder="t('admin.products.form.classification.search')" />
    <div class="flex flex-wrap items-center gap-2" role="group">
      <button v-for="item in items" :key="item.id" type="button" :disabled="disabled" :aria-pressed="selectedIds.includes(item.id)" :class="chip(selectedIds.includes(item.id))" @click="toggle(item.id)">{{ label(item) }}</button>
      <span v-if="isEmpty" class="text-muted-foreground text-sm">{{ t(`admin.products.form.classification.${ns}.empty`) }}</span>
      <span v-else-if="debounced && items.length === 0" class="text-muted-foreground text-sm">{{ t("admin.products.form.classification.noMatches") }}</span>
      <Button v-if="canCreate && !disabled" type="button" variant="outline" size="sm" @click="dialogOpen = true">+ {{ t(`admin.products.form.classification.${ns}.create`) }}</Button>
    </div>
    <BrandFormDialog v-if="kind === 'brands' && canCreate" v-model:open="dialogOpen" @created="created" />
    <ScentNoteFormDialog v-else-if="kind === 'scent-notes' && canCreate" v-model:open="dialogOpen" @created="created" />
    <OccasionFormDialog v-else-if="kind === 'occasions' && canCreate" v-model:open="dialogOpen" @created="created" />
  </div>
</template>
