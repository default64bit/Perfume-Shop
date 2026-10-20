<script setup lang="ts">
import { IconPlus } from "@tabler/icons-vue";
import { h } from "vue";
import type { ColumnDef } from "@tanstack/vue-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable, type DataTableFeatures } from "@/components/ui/data-table";
import { Skeleton } from "@/components/ui/skeleton";
import { ADMIN_NAV_ICONS } from "~/components/admin/admin-nav-icons";
import AdminEmptyState from "~/components/admin/AdminEmptyState.vue";
import BottleSizeFormDialog from "~/components/admin/BottleSizeFormDialog.vue";
import { useAdminBottleSizesList } from "~/composables/admin/useAdminBottleSizes";
import { ADMIN_PAGE_SIZE } from "~~/shared/schemas/admin-list";
import type { AdminBottleSizeRow } from "~~/shared/schemas/admin-bottle-sizes";
import { formatDate } from "~~/shared/utils/format-date";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";

// Bottle sizes list (admin-bottle-sizes spec): server-driven table, `page` in the URL, one create
// dialog. Sizes are never searched (the list is short).
definePageMeta({ permission: "manage-bottle-sizes" });

const { t, locale } = useI18n();
const route = useRoute();
const router = useRouter();
useHead({ title: () => t("admin.nav.items.bottleSizes") });

const digitLocale = computed(() => (locale.value === "en" ? "en" : "fa"));
const digits = (value: number) => toLocaleDigits(String(value), digitLocale.value);
// The URL is the single source of the list state: `page`.
const page = computed(() => {
  const value = Number(route.query.page);
  return Number.isInteger(value) && value >= 1 ? value : 1;
});
const setPage = (next: number) => router.replace({ query: next > 1 ? { page: String(next) } : {} });

const list = useAdminBottleSizesList(computed(() => ({ page: page.value })));
const total = computed(() => list.data.value?.total ?? 0);
// No sizes at all: the page shows one empty-state Card instead of the table.
const isEmpty = computed(() => Boolean(list.data.value) && total.value === 0);
// A page past the end moves to the last page (the server answers 200 with no rows).
watch(
  () => list.data.value,
  (data) => {
    if (data && data.items.length === 0 && data.total > 0 && page.value > 1) setPage(Math.ceil(data.total / ADMIN_PAGE_SIZE));
  },
);

const coverageCell = (size: AdminBottleSizeRow) => {
  if (size.enabled) return h("span", null, t("admin.bottleSizes.coverage.enabled", { count: digits(size.pricedCount) }, size.pricedCount));
  const { publishedTotal, publishedPriced, draftMissing, archivedMissing } = size.coverage;
  const others = draftMissing + archivedMissing;
  return h("div", { class: "grid" }, [
    h("span", null, publishedTotal === 0 ? t("admin.bottleSizes.coverage.noPublished") : t("admin.bottleSizes.coverage.disabled", { priced: digits(publishedPriced), total: digits(publishedTotal) })),
    others > 0 ? h("span", { class: "text-muted-foreground text-xs" }, t("admin.bottleSizes.coverage.otherMissing", { count: digits(others) }, others)) : null,
  ]);
};

const columns = computed<ColumnDef<DataTableFeatures, AdminBottleSizeRow>[]>(() => [
  {
    id: "size",
    header: t("admin.bottleSizes.columns.size"),
    cell: ({ row }) => h("span", { class: "font-medium" }, t("admin.bottleSizes.sizeLabel", { ml: digits(row.original.sizeMl) })),
  },
  {
    id: "status",
    header: t("admin.bottleSizes.columns.status"),
    cell: ({ row }) => h(Badge, { variant: row.original.enabled ? "default" : "secondary" }, () => t(`admin.bottleSizes.status.${row.original.enabled ? "enabled" : "disabled"}`)),
  },
  { id: "coverage", header: t("admin.bottleSizes.columns.coverage"), cell: ({ row }) => coverageCell(row.original) },
  { id: "updated", header: t("admin.bottleSizes.columns.updated"), cell: ({ row }) => formatDate(row.original.updatedAt, digitLocale.value) },
]);

const formOpen = ref(false);
</script>

<template>
  <div class="flex flex-col gap-4">
    <AdminPageHeader :title="t('admin.nav.items.bottleSizes')" :icon="ADMIN_NAV_ICONS['bottle-sizes']">
      <template v-if="!isEmpty" #actions>
        <Button type="button" @click="formOpen = true"><IconPlus aria-hidden="true" />{{ t("admin.bottleSizes.newButton") }}</Button>
      </template>
    </AdminPageHeader>

    <div v-if="list.isError.value && !list.data.value" role="alert" class="flex flex-col items-start gap-3 rounded-lg border p-4">
      <p class="text-sm font-medium">{{ t("admin.bottleSizes.loadError") }}</p>
      <Button type="button" variant="outline" size="sm" @click="list.refetch()">{{ t("admin.shell.retry") }}</Button>
    </div>
    <div v-else-if="list.isPending.value" class="grid gap-2" data-slot="bottle-sizes-loading" aria-busy="true">
      <Skeleton v-for="n in 5" :key="n" class="h-12 w-full" />
    </div>
    <AdminEmptyState v-else-if="isEmpty" :icon="ADMIN_NAV_ICONS['bottle-sizes']" :title="t('admin.bottleSizes.empty.title')" :description="t('admin.bottleSizes.empty.description')">
      <template #actions>
        <Button type="button" @click="formOpen = true"><IconPlus aria-hidden="true" />{{ t("admin.bottleSizes.newButton") }}</Button>
      </template>
    </AdminEmptyState>
    <div v-else :class="list.isPlaceholderData.value ? 'opacity-60' : undefined">
      <DataTable
        :columns="columns"
        :data="list.data.value?.items ?? []"
        :row-count="total"
        :page-size="ADMIN_PAGE_SIZE"
        :page="page"
        @update:page="(next: number) => setPage(next)"
      />
    </div>

    <BottleSizeFormDialog v-model:open="formOpen" />
  </div>
</template>
