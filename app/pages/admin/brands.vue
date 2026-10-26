<script setup lang="ts">
import { IconPlus } from "@tabler/icons-vue";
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
import {
  DataTable,
  DataTableEmpty,
  type DataTableFeatures,
} from "@/components/ui/data-table";
import { Skeleton } from "@/components/ui/skeleton";
import { ADMIN_NAV_ICONS } from "~/components/admin/admin-nav-icons";
import AdminSearchInput from "~/components/admin/AdminSearchInput.vue";
import AdminEmptyState from "~/components/admin/AdminEmptyState.vue";
import BrandFormDialog from "~/components/admin/BrandFormDialog.vue";
import BrandRowActions from "~/components/admin/BrandRowActions.vue";
import {
  useAdminBrandsList,
  useBrandMutations,
} from "~/composables/admin/useAdminBrands";
import { ADMIN_PAGE_SIZE } from "~~/shared/schemas/admin-list";
import type { AdminBrandRow } from "~~/shared/schemas/admin-brands";
import { parseApiError } from "~~/shared/utils/api-error-client";
import { formatDate } from "~~/shared/utils/format-date";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";

definePageMeta({ permission: "manage-brands" });

const { t, locale } = useI18n();
const route = useRoute();
const router = useRouter();
useHead({ title: () => t("admin.nav.items.brands") });

const digitLocale = computed(() => (locale.value === "en" ? "en" : "fa"));
// The URL is the single source of the list state: `q` and `page`.
const q = computed(() =>
  typeof route.query.q === "string" ? route.query.q.trim() : "",
);
const page = computed(() => {
  const value = Number(route.query.page);
  return Number.isInteger(value) && value >= 1 ? value : 1;
});
const setQuery = (next: { q?: string; page?: number }) => {
  const query: Record<string, string> = {};
  const nextQ = next.q ?? q.value;
  const nextPage = next.page ?? page.value;
  if (nextQ) query.q = nextQ;
  if (nextPage > 1) query.page = String(nextPage);
  return router.replace({ query });
};

const searchText = ref(q.value);
watch(q, (value) => (searchText.value = value));
const applySearch = useDebounceFn(
  (value: string) => setQuery({ q: value.trim(), page: 1 }),
  300,
);
watch(searchText, (value) => {
  if (value.trim() !== q.value) applySearch(value);
});

const list = useAdminBrandsList(
  computed(() => ({ page: page.value, q: q.value })),
);
const total = computed(() => list.data.value?.total ?? 0);
// No brands at all (not merely no search match): the page shows one empty-state Card instead of the table.
const isEmpty = computed(
  () => Boolean(list.data.value) && total.value === 0 && !q.value,
);
// A page past the end moves to the last page (the server answers 200 with no rows).
watch(
  () => list.data.value,
  (data) => {
    if (data && data.items.length === 0 && data.total > 0 && page.value > 1)
      setQuery({ page: Math.ceil(data.total / ADMIN_PAGE_SIZE) });
  },
);

const columns = computed<ColumnDef<DataTableFeatures, AdminBrandRow>[]>(() => [
  {
    id: "image",
    header: t("admin.brands.columns.image"),
    cell: ({ row }) =>
      row.original.image
        ? h("img", {
            src: row.original.image.url,
            alt:
              locale.value === "en"
                ? row.original.image.altEn
                : row.original.image.altFa,
            class: "bg-muted size-10 rounded-md object-contain",
            loading: "lazy",
          })
        : h("div", {
            class: "bg-muted size-10 rounded-md",
            "aria-hidden": "true",
          }),
  },
  {
    id: "name",
    header: t("admin.brands.columns.name"),
    cell: ({ row }) =>
      h("div", { class: "grid" }, [
        h("span", { class: "font-medium" }, row.original.nameEn),
        h(
          "span",
          { class: "text-muted-foreground text-xs" },
          row.original.nameFa ?? t("admin.brands.noAlias"),
        ),
      ]),
  },
  {
    id: "perfumes",
    header: t("admin.brands.columns.perfumes"),
    cell: ({ row }) =>
      toLocaleDigits(String(row.original.perfumeCount), digitLocale.value),
  },
  {
    id: "updated",
    header: t("admin.brands.columns.updated"),
    cell: ({ row }) => formatDate(row.original.updatedAt, digitLocale.value),
  },
  {
    id: "actions",
    header: t("admin.brands.columns.actions"),
    cell: ({ row }) =>
      h(BrandRowActions, {
        brand: row.original,
        onEdit: () => openForm(row.original),
        onDelete: () => askDelete(row.original),
      }),
  },
]);

// Create / edit dialog and delete confirmation.
const formOpen = ref(false);
const editing = ref<AdminBrandRow | null>(null);
const openForm = (brand: AdminBrandRow | null) => {
  editing.value = brand;
  formOpen.value = true;
};
// `deleting` outlives the dialog's closing: the confirm button closes the dialog before its click handler runs.
const deleting = ref<AdminBrandRow | null>(null);
const deleteOpen = ref(false);
const askDelete = (brand: AdminBrandRow) => {
  deleting.value = brand;
  deleteOpen.value = true;
};
const { remove } = useBrandMutations();
async function confirmDelete() {
  const brand = deleting.value;
  if (!brand) return;
  try {
    await remove.mutateAsync(brand.id);
    toast.success(t("admin.brands.toast.deleted"));
  } catch (error) {
    const parsed = parseApiError(error);
    if (parsed.code === "in_use") toast.error(t("admin.brands.toast.inUse"));
    else if (parsed.status !== 401 && parsed.status !== 403)
      toast.error(t("admin.brands.toast.deleteFailed"));
  } finally {
    deleting.value = null;
  }
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <AdminPageHeader
      :title="t('admin.nav.items.brands')"
      :icon="ADMIN_NAV_ICONS.brands"
    >
      <template v-if="!isEmpty" #actions>
        <Button type="button" @click="openForm(null)"
          ><IconPlus aria-hidden="true" />{{
            t("admin.brands.newButton")
          }}</Button
        >
      </template>
      <template v-if="!isEmpty" #toolbar>
        <AdminSearchInput
          v-model="searchText"
          class="max-w-sm"
          :aria-label="t('admin.brands.searchLabel')"
          :placeholder="t('admin.brands.searchPlaceholder')"
        />
      </template>
    </AdminPageHeader>

    <div
      v-if="list.isError.value && !list.data.value"
      role="alert"
      class="flex flex-col items-start gap-3 rounded-lg border p-4"
    >
      <p class="text-sm font-medium">{{ t("admin.brands.loadError") }}</p>
      <Button
        type="button"
        variant="outline"
        size="sm"
        @click="list.refetch()"
        >{{ t("admin.shell.retry") }}</Button
      >
    </div>
    <div
      v-else-if="list.isPending.value"
      class="grid gap-2"
      data-slot="brands-loading"
      aria-busy="true"
    >
      <Skeleton v-for="n in 5" :key="n" class="h-12 w-full" />
    </div>
    <AdminEmptyState
      v-else-if="isEmpty"
      :icon="ADMIN_NAV_ICONS.brands"
      :title="t('admin.brands.empty.title')"
      :description="t('admin.brands.empty.description')"
    >
      <template #actions>
        <Button type="button" @click="openForm(null)"
          ><IconPlus aria-hidden="true" />{{
            t("admin.brands.newButton")
          }}</Button
        >
      </template>
    </AdminEmptyState>
    <div
      v-else
      :class="list.isPlaceholderData.value ? 'opacity-60' : undefined"
    >
      <DataTable
        :columns="columns"
        :data="list.data.value?.items ?? []"
        :row-count="total"
        :page-size="ADMIN_PAGE_SIZE"
        :page="page"
        @update:page="(next: number) => setQuery({ page: next })"
      >
        <template #empty>
          <DataTableEmpty
            :title="t('admin.brands.noResults.title')"
            :description="t('admin.brands.noResults.description')"
          >
            <Button
              type="button"
              variant="outline"
              @click="setQuery({ q: '', page: 1 })"
              >{{ t("admin.brands.clearSearch") }}</Button
            >
          </DataTableEmpty>
        </template>
      </DataTable>
    </div>

    <BrandFormDialog v-model:open="formOpen" :brand="editing" />

    <AlertDialog v-model:open="deleteOpen">
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{{
            t("admin.brands.deleteDialog.title")
          }}</AlertDialogTitle>
          <AlertDialogDescription>{{
            t("admin.brands.deleteDialog.description", {
              name: deleting?.nameEn ?? "",
            })
          }}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{{
            t("admin.brands.deleteDialog.cancel")
          }}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" @click="confirmDelete">{{
            t("admin.brands.deleteDialog.confirm")
          }}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>
