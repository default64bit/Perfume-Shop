<script setup lang="ts">
import { IconPhoto } from "@tabler/icons-vue";
import { useDebounceFn } from "@vueuse/core";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import AdminSearchInput from "~/components/admin/AdminSearchInput.vue";
import { useAdminBlogPerfumeSearch } from "~/composables/admin/blog/useAdminBlogPerfumes";
import type { AdminBlogPerfumePickerItem } from "~~/shared/schemas/admin-blog";

// A searchable Perfume list (debounced 300 ms) over the Blog-scoped picker endpoint, used by the typed Link dialog
// and the Perfume card insertion. Choosing a row emits it; `disabledIds` greys out perfumes that cannot be picked.
const props = defineProps<{ id: string; active: boolean; disabledIds?: string[]; disableAll?: boolean }>();
const emit = defineEmits<{ select: [item: AdminBlogPerfumePickerItem] }>();
const { t, locale } = useI18n();

const text = ref("");
const q = ref("");
const apply = useDebounceFn((value: string) => (q.value = value.trim()), 300);
watch(text, (value) => apply(value));
const search = useAdminBlogPerfumeSearch(q, toRef(props, "active"));
const items = computed(() => search.data.value?.items ?? []);

const nameOf = (item: AdminBlogPerfumePickerItem) => ((locale.value === "en" ? (item.nameEn ?? item.nameFa) : (item.nameFa ?? item.nameEn)) ?? t("admin.blog.editor.perfumeCard.unknown"));
const brandOf = (item: AdminBlogPerfumePickerItem) => (item.brandName ? (locale.value === "en" ? item.brandName.en : (item.brandName.fa ?? item.brandName.en)) : "");
const disabled = (item: AdminBlogPerfumePickerItem) => props.disableAll || (props.disabledIds?.includes(item.id) ?? false);
</script>

<template>
  <div class="grid gap-2" data-slot="perfume-picker">
    <Label :for="`${id}-search`" class="text-sm">{{ t("admin.blog.editor.picker.label") }}</Label>
    <AdminSearchInput :id="`${id}-search`" v-model="text" :aria-label="t('admin.blog.editor.picker.label')" :placeholder="t('admin.blog.editor.picker.placeholder')" />
    <div v-if="search.isError.value && !search.data.value" class="grid gap-2" role="alert">
      <p class="text-destructive text-sm">{{ t("admin.blog.editor.picker.error") }}</p>
      <div><Button type="button" variant="outline" size="sm" @click="search.refetch()">{{ t("admin.shell.retry") }}</Button></div>
    </div>
    <div v-else-if="search.isPending.value" class="grid gap-2" aria-busy="true"><Skeleton v-for="n in 3" :key="n" class="h-12 w-full" /></div>
    <p v-else-if="items.length === 0" class="text-muted-foreground text-sm" role="status">{{ t("admin.blog.editor.picker.empty") }}</p>
    <ul v-else class="grid max-h-64 gap-1 overflow-y-auto" :aria-label="t('admin.blog.editor.picker.results')" data-slot="picker-results">
      <li v-for="item in items" :key="item.id">
        <button
          type="button"
          class="hover:bg-accent focus-visible:ring-ring/50 flex w-full items-center gap-3 rounded-md border p-2 text-start outline-none focus-visible:ring-3 disabled:opacity-50"
          :disabled="disabled(item)"
          :data-perfume-id="item.id"
          @click="emit('select', item)"
        >
          <img v-if="item.thumbnailUrl" :src="item.thumbnailUrl" alt="" class="bg-muted size-10 shrink-0 rounded-md object-cover" loading="lazy">
          <span v-else class="bg-muted text-muted-foreground flex size-10 shrink-0 items-center justify-center rounded-md" aria-hidden="true"><IconPhoto class="size-4" /></span>
          <span class="grid min-w-0 flex-1">
            <span class="truncate text-sm font-medium">{{ nameOf(item) }}</span>
            <span v-if="brandOf(item)" class="text-muted-foreground truncate text-xs">{{ brandOf(item) }}</span>
          </span>
          <Badge v-if="item.status !== 'published'" variant="outline">{{ t(`admin.products.status.${item.status}`) }}</Badge>
        </button>
      </li>
    </ul>
  </div>
</template>
