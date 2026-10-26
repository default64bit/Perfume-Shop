<script setup lang="ts">
import { IconChevronDown } from "@tabler/icons-vue";
import { useDebounceFn } from "@vueuse/core";
import { Button } from "@/components/ui/button";
import AdminSearchInput from "~/components/admin/AdminSearchInput.vue";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useAdminOptions } from "~/composables/admin/useAdminOptions";
import type { BrandOption } from "~~/shared/schemas/admin-options";

// The brand filter of the Products list: a typeahead over the read-only brand options, plus
// "All brands" and "No brand" (drafts that have no brand yet).
const model = defineModel<string | undefined>({ required: true });
const { t, locale } = useI18n();
const open = ref(false);
const search = ref("");
const debounced = ref("");
const applySearch = useDebounceFn((value: string) => (debounced.value = value.trim()), 250);
watch(search, (value) => applySearch(value));
watch(open, (isOpen) => {
  if (!isOpen) {
    search.value = "";
    debounced.value = "";
  }
});

const options = useAdminOptions("brands", computed(() => ({ q: debounced.value, limit: 20 })), open);
const selectedId = computed(() => (model.value && model.value !== "none" ? model.value : undefined));
const selected = useAdminOptions("brands", computed(() => ({ ids: selectedId.value ? [selectedId.value] : [] })));

const brandName = (brand: BrandOption) => (locale.value === "fa" && brand.nameFa ? brand.nameFa : brand.nameEn);
const label = computed(() => {
  if (!model.value) return t("admin.products.filters.allBrands");
  if (model.value === "none") return t("admin.products.filters.noBrand");
  const found = selected.data.value?.items[0] as BrandOption | undefined;
  return found ? brandName(found) : "…";
});
const choose = (value: string | undefined) => {
  model.value = value;
  open.value = false;
};
</script>

<template>
  <Popover v-model:open="open">
    <PopoverTrigger as-child>
      <Button type="button" variant="outline" class="w-44 justify-between font-normal" :aria-label="`${t('admin.products.filters.brand')}: ${label}`">
        <span class="truncate">{{ label }}</span>
        <IconChevronDown class="text-muted-foreground" aria-hidden="true" />
      </Button>
    </PopoverTrigger>
    <PopoverContent align="start" class="w-64 p-2">
      <AdminSearchInput v-model="search" class="mb-2" :aria-label="t('admin.products.filters.searchBrands')" :placeholder="t('admin.products.filters.searchBrands')" />
      <ul class="grid max-h-64 gap-0.5 overflow-y-auto" role="listbox" :aria-label="t('admin.products.filters.brand')">
        <li v-for="item in [{ value: undefined, text: t('admin.products.filters.allBrands') }, { value: 'none', text: t('admin.products.filters.noBrand') }]" :key="item.value ?? 'all'">
          <button type="button" role="option" :aria-selected="model === item.value" class="hover:bg-muted w-full rounded-md px-2 py-1.5 text-start text-sm aria-selected:font-medium" @click="choose(item.value)">{{ item.text }}</button>
        </li>
        <li v-for="brand in (options.data.value?.items ?? []) as BrandOption[]" :key="brand.id">
          <button type="button" role="option" :aria-selected="model === brand.id" class="hover:bg-muted w-full rounded-md px-2 py-1.5 text-start text-sm aria-selected:font-medium" @click="choose(brand.id)">{{ brandName(brand) }}</button>
        </li>
        <li v-if="options.data.value && options.data.value.items.length === 0" class="text-muted-foreground px-2 py-1.5 text-sm">{{ t("admin.products.filters.noBrandsFound") }}</li>
      </ul>
    </PopoverContent>
  </Popover>
</template>
