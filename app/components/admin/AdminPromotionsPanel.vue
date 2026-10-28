<script setup lang="ts">
import { IconPlus } from "@tabler/icons-vue";
import { h } from "vue";
import type { ColumnDef } from "@tanstack/vue-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable, DataTableEmpty, type DataTableFeatures } from "@/components/ui/data-table";
import { Skeleton } from "@/components/ui/skeleton";
import AdminEmptyState from "~/components/admin/AdminEmptyState.vue";
import PromotionFormDialog from "~/components/admin/PromotionFormDialog.vue";
import { ADMIN_NAV_ICONS } from "~/components/admin/admin-nav-icons";
import { useAdminPromotionsList } from "~/composables/admin/useAdminPromotions";
import { ADMIN_PAGE_SIZE } from "~~/shared/schemas/admin-list";
import type { AdminPromotionRow } from "~~/shared/schemas/admin-promotions";
import { formatDateTime } from "~~/shared/utils/format-date";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { buildPromotionListUrlQuery, parsePromotionListUrl } from "~~/shared/utils/promotion-list-url";

// The Promotions list. The page header owns New promotion, search and the status filter.
const createOpen = defineModel<boolean>("createOpen", { default: false });
const route = useRoute();
const router = useRouter();
const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const num = (value: number) => toLocaleDigits(String(value), digits.value);

const state = computed(() => parsePromotionListUrl(route.query));
const hasFilters = computed(() => Boolean(state.value.q || state.value.status));
const list = useAdminPromotionsList(state);
const total = computed(() => list.data.value?.total ?? 0);
const isEmpty = computed(() => Boolean(list.data.value) && total.value === 0 && !hasFilters.value);
const setPage = (next: number) => router.replace({ query: buildPromotionListUrlQuery({ ...state.value, page: next }) });
const clearFilters = () => router.replace({ query: { tab: "promotions" } });

watch(
  () => list.data.value,
  (data) => {
    if (data && data.items.length === 0 && data.total > 0 && state.value.page > 1) {
      void router.replace({ query: buildPromotionListUrlQuery({ ...state.value, page: Math.ceil(data.total / ADMIN_PAGE_SIZE) }) });
    }
  },
);

const titleOf = (row: AdminPromotionRow) => (locale.value === "en" ? row.title.en || row.title.fa : row.title.fa || row.title.en);
const statusVariant = { active: "default", scheduled: "secondary", ended: "outline", disabled: "outline" } as const;

const columns = computed<ColumnDef<DataTableFeatures, AdminPromotionRow>[]>(() => [
  {
    id: "title",
    header: t("admin.promotions.columns.title"),
    cell: ({ row }) => h("span", { class: "font-medium" }, titleOf(row.original)),
  },
  {
    id: "percentage",
    header: t("admin.promotions.columns.percentage"),
    cell: ({ row }) => h("span", { class: "tabular-nums text-base font-semibold" }, t("admin.promotions.percent", { value: num(row.original.percentage) })),
  },
  {
    id: "target",
    header: t("admin.promotions.columns.target"),
    cell: ({ row }) => {
      const target = row.original.target;
      if (target.kind === "all") return t("admin.promotions.target.all");
      if (target.kind === "gender" || target.kind === "temperature") return t(`admin.promotions.target.${target.kind}.${target.value}`);
      return t(`admin.promotions.target.${target.kind}`, target.count);
    },
  },
  {
    id: "window",
    header: t("admin.promotions.columns.window"),
    cell: ({ row }) => h("div", { class: "grid gap-0.5 text-sm whitespace-nowrap" }, [
      h("span", t("admin.promotions.windowFrom", { time: formatDateTime(row.original.startsAt, digits.value) })),
      h("span", { class: "text-muted-foreground" }, t("admin.promotions.windowTo", { time: formatDateTime(row.original.endsAt, digits.value) })),
    ]),
  },
  {
    id: "status",
    header: t("admin.promotions.columns.status"),
    cell: ({ row }) => h(Badge, { variant: statusVariant[row.original.status] }, () => t(`admin.promotions.status.${row.original.status}`)),
  },
]);
</script>

<template>
  <div class="flex flex-col gap-4">
    <div v-if="list.isError.value && !list.data.value" role="alert" class="flex flex-col items-start gap-3 rounded-lg border p-4">
      <p class="text-sm font-medium">{{ t("admin.promotions.loadError") }}</p>
      <Button type="button" variant="outline" size="sm" @click="list.refetch()">{{ t("admin.shell.retry") }}</Button>
    </div>
    <div v-else-if="list.isPending.value" class="grid gap-2" data-slot="promotions-loading" aria-busy="true">
      <Skeleton v-for="n in 5" :key="n" class="h-14 w-full" />
    </div>
    <AdminEmptyState v-else-if="isEmpty" :icon="ADMIN_NAV_ICONS.discounts" :title="t('admin.promotions.empty.title')" :description="t('admin.promotions.empty.description')">
      <template #actions>
        <Button type="button" data-slot="new-promotion" @click="createOpen = true"><IconPlus aria-hidden="true" />{{ t("admin.promotions.newButton") }}</Button>
      </template>
    </AdminEmptyState>
    <div v-else class="overflow-x-auto" :class="list.isPlaceholderData.value ? 'opacity-60' : undefined">
      <DataTable :columns="columns" :data="list.data.value?.items ?? []" :row-count="total" :page-size="ADMIN_PAGE_SIZE" :page="state.page" @update:page="setPage">
        <template #empty>
          <DataTableEmpty :title="t('admin.promotions.noResults.title')" :description="t('admin.promotions.noResults.description')">
            <Button type="button" variant="outline" @click="clearFilters">{{ t("admin.promotions.clearFilters") }}</Button>
          </DataTableEmpty>
        </template>
      </DataTable>
    </div>
    <PromotionFormDialog v-model:open="createOpen" />
  </div>
</template>
