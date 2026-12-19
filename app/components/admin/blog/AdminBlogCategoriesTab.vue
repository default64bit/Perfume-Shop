<script setup lang="ts">
import { IconFolder, IconPlus } from "@tabler/icons-vue";
import { useDebounceFn } from "@vueuse/core";
import { h } from "vue";
import { toast } from "vue-sonner";
import type { ColumnDef } from "@tanstack/vue-table";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { DataTable, DataTableEmpty, type DataTableFeatures } from "@/components/ui/data-table";
import { Skeleton } from "@/components/ui/skeleton";
import AdminCardList from "~/components/admin/AdminCardList.vue";
import AdminEmptyState from "~/components/admin/AdminEmptyState.vue";
import AdminRowCard from "~/components/admin/AdminRowCard.vue";
import AdminSearchInput from "~/components/admin/AdminSearchInput.vue";
import AdminViewSwitch from "~/components/admin/AdminViewSwitch.vue";
import type { AdminCardFact, AdminListView } from "~/components/admin/admin-list-view";
import AdminBlogCategoryDialog from "~/components/admin/blog/AdminBlogCategoryDialog.vue";
import AdminBlogCategoryRowActions from "~/components/admin/blog/AdminBlogCategoryRowActions.vue";
import {
  useAdminBlogCategoriesList,
  useAdminBlogCategoryMutations,
} from "~/composables/admin/blog/useAdminBlogCategories";
import type { AdminBlogCategoryRow } from "~~/shared/schemas/admin-blog";
import { ADMIN_PAGE_SIZE } from "~~/shared/schemas/admin-list";
import {
  buildAdminBlogCategoriesUrlQuery,
  parseAdminBlogCategoriesUrl,
  type AdminBlogCategoriesUrlState,
} from "~~/shared/utils/admin-blog-list-url";
import { parseApiError } from "~~/shared/utils/api-error-client";
import { formatDate } from "~~/shared/utils/format-date";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";

const props = defineProps<{ active: boolean }>();

const { t, locale } = useI18n();
const route = useRoute();
const router = useRouter();

const digitLocale = computed(() => (locale.value === "en" ? "en" : "fa"));

// View toggle is held in page memory only (never in URL or storage, ADR-0033).
const view = ref<AdminListView>("table");

const state = computed<AdminBlogCategoriesUrlState>(() =>
  props.active ? parseAdminBlogCategoriesUrl(route.query) : { page: 1 },
);
const hasSearch = computed(() => Boolean(state.value.q));

const setState = (next: Partial<AdminBlogCategoriesUrlState>) => {
  if (!props.active) return;
  return router.replace({ query: buildAdminBlogCategoriesUrlQuery({ ...state.value, page: 1, ...next }) });
};

const searchText = ref(state.value.q ?? "");
watch(
  () => state.value.q,
  (value) => {
    searchText.value = value ?? "";
  },
);
const applySearch = useDebounceFn((value: string) => {
  if (!props.active) return;
  setState({ q: value.trim() || undefined });
}, 300);
watch(searchText, (value) => {
  if (!props.active) return;
  if (value.trim() !== (state.value.q ?? "")) applySearch(value);
});

const list = useAdminBlogCategoriesList(state);
const total = computed(() => list.data.value?.total ?? 0);
const isEmpty = computed(() => Boolean(list.data.value) && total.value === 0 && !hasSearch.value);

watch(
  () => list.data.value,
  (data) => {
    if (props.active && data && data.items.length === 0 && data.total > 0 && state.value.page > 1) {
      setState({ page: Math.ceil(data.total / ADMIN_PAGE_SIZE) });
    }
  },
);

// Inline Create / Edit modal dialog
const formOpen = ref(false);
const editing = ref<AdminBlogCategoryRow | null>(null);

const openCreate = () => {
  editing.value = null;
  formOpen.value = true;
};

const openEdit = (category: AdminBlogCategoryRow) => {
  editing.value = category;
  formOpen.value = true;
};

defineExpose({ openCreate });

// Delete confirmation dialog
const { remove } = useAdminBlogCategoryMutations();
const deleting = ref<AdminBlogCategoryRow | null>(null);
const deleteOpen = ref(false);

const askDelete = (category: AdminBlogCategoryRow) => {
  deleting.value = category;
  deleteOpen.value = true;
};

const displayName = (category: AdminBlogCategoryRow) => (locale.value === "en" ? category.nameEn : category.nameFa);

async function confirmDelete() {
  const category = deleting.value;
  if (!category) return;
  try {
    await remove.mutateAsync(category.id);
    toast.success(t("admin.blog.categories.toast.deleted"));
  } catch (error) {
    const parsed = parseApiError(error);
    if (parsed.code === "in_use") {
      toast.error(t("admin.blog.categories.toast.inUse"));
      list.refetch();
    } else if (parsed.status !== 401 && parsed.status !== 403) {
      toast.error(t("admin.blog.categories.toast.deleteFailed"));
    }
  } finally {
    deleting.value = null;
  }
}

const columns = computed<ColumnDef<DataTableFeatures, AdminBlogCategoryRow>[]>(() => [
  {
    id: "nameFa",
    header: t("admin.blog.categories.columns.nameFa"),
    cell: ({ row }) => h("span", { dir: "rtl", class: "font-medium" }, row.original.nameFa),
  },
  {
    id: "nameEn",
    header: t("admin.blog.categories.columns.nameEn"),
    cell: ({ row }) => h("span", { dir: "ltr", class: "font-medium" }, row.original.nameEn),
  },
  {
    id: "slug",
    header: t("admin.blog.categories.columns.slug"),
    cell: ({ row }) => h("span", { dir: "ltr", class: "text-muted-foreground font-mono text-xs" }, row.original.slug),
  },
  {
    id: "articleCount",
    header: t("admin.blog.categories.columns.articles"),
    cell: ({ row }) =>
      h("span", { class: "tabular-nums" }, toLocaleDigits(String(row.original.articleCount), digitLocale.value)),
  },
  {
    id: "updated",
    header: t("admin.blog.categories.columns.updated"),
    cell: ({ row }) => formatDate(row.original.updatedAt, digitLocale.value),
  },
  {
    id: "actions",
    header: t("admin.blog.categories.columns.actions"),
    cell: ({ row }) =>
      h(AdminBlogCategoryRowActions, {
        category: row.original,
        onEdit: () => openEdit(row.original),
        onDelete: () => askDelete(row.original),
      }),
  },
]);

const cardFacts = (category: AdminBlogCategoryRow): AdminCardFact[] => [
  { label: t("admin.blog.categories.columns.slug"), value: category.slug, ltr: true },
  {
    label: t("admin.blog.categories.columns.articles"),
    value: toLocaleDigits(String(category.articleCount), digitLocale.value),
  },
  { label: t("admin.blog.categories.columns.updated"), value: formatDate(category.updatedAt, digitLocale.value) },
];
</script>

<template>
  <div class="flex flex-col gap-4" data-slot="blog-categories-tab">
    <div v-if="!isEmpty" class="flex w-full flex-wrap items-center gap-2" role="search">
      <AdminSearchInput
        v-model="searchText"
        class="max-w-xs min-w-48 flex-1"
        :aria-label="t('admin.blog.categories.searchLabel')"
        :placeholder="t('admin.blog.categories.searchPlaceholder')"
      />
      <Button v-if="hasSearch" type="button" variant="ghost" @click="setState({ q: undefined, page: 1 })">
        {{ t("admin.blog.categories.clearSearch") }}
      </Button>
      <AdminViewSwitch v-model="view" />
    </div>

    <div v-if="list.isError.value && !list.data.value" role="alert" class="flex flex-col items-start gap-3 rounded-lg border p-4">
      <p class="text-sm font-medium">{{ t("admin.blog.categories.loadError") }}</p>
      <Button type="button" variant="outline" size="sm" @click="list.refetch()">{{ t("admin.shell.retry") }}</Button>
    </div>

    <div v-else-if="list.isPending.value" class="grid gap-2" data-slot="list-loading" aria-busy="true">
      <Skeleton v-for="n in 5" :key="n" class="h-14 w-full" />
    </div>

    <AdminEmptyState
      v-else-if="isEmpty"
      :icon="IconFolder"
      :title="t('admin.blog.categories.empty.title')"
      :description="t('admin.blog.categories.empty.description')"
    >
      <template #actions>
        <Button type="button" @click="openCreate">
          <IconPlus aria-hidden="true" />{{ t("admin.blog.categories.newButton") }}
        </Button>
      </template>
    </AdminEmptyState>

    <div
      v-else-if="view === 'table'"
      class="overflow-x-auto"
      :class="list.isPlaceholderData.value ? 'opacity-60' : undefined"
    >
      <DataTable
        :columns="columns"
        :data="list.data.value?.items ?? []"
        :row-count="total"
        :page-size="ADMIN_PAGE_SIZE"
        :page="state.page"
        @update:page="(next: number) => setState({ page: next })"
      >
        <template #empty>
          <DataTableEmpty
            :title="t('admin.blog.categories.noResults.title')"
            :description="t('admin.blog.categories.noResults.description')"
          >
            <Button type="button" variant="outline" @click="setState({ q: undefined, page: 1 })">
              {{ t("admin.blog.categories.clearSearch") }}
            </Button>
          </DataTableEmpty>
        </template>
      </DataTable>
    </div>

    <div v-else :class="list.isPlaceholderData.value ? 'opacity-60' : undefined">
      <AdminCardList
        :items="list.data.value?.items ?? []"
        :total="total"
        :page-size="ADMIN_PAGE_SIZE"
        :page="state.page"
        layout="rows"
        :label="t('admin.blog.tabs.categories')"
        @update:page="(next: number) => setState({ page: next })"
      >
        <template #default="{ item }">
          <AdminRowCard
            :title="locale === 'en' ? item.nameEn : item.nameFa"
            :subtitle="locale === 'en' ? item.nameFa : item.nameEn"
            :facts="cardFacts(item)"
          >
            <template #actions>
              <AdminBlogCategoryRowActions :category="item" @edit="openEdit(item)" @delete="askDelete(item)" />
            </template>
          </AdminRowCard>
        </template>
        <template #empty>
          <DataTableEmpty
            :title="t('admin.blog.categories.noResults.title')"
            :description="t('admin.blog.categories.noResults.description')"
          >
            <Button type="button" variant="outline" @click="setState({ q: undefined, page: 1 })">
              {{ t("admin.blog.categories.clearSearch") }}
            </Button>
          </DataTableEmpty>
        </template>
      </AdminCardList>
    </div>

    <AdminBlogCategoryDialog v-model:open="formOpen" :record="editing" />

    <AlertDialog v-model:open="deleteOpen">
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{{ t("admin.blog.categories.deleteDialog.title") }}</AlertDialogTitle>
          <AlertDialogDescription>
            {{
              t("admin.blog.categories.deleteDialog.description", {
                name: deleting ? displayName(deleting) : "",
              })
            }}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{{ t("admin.blog.categories.deleteDialog.cancel") }}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" @click="confirmDelete">
            {{ t("admin.blog.categories.deleteDialog.confirm") }}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>
