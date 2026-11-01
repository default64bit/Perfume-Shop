<script setup lang="ts">
import { useDebounceFn } from "@vueuse/core";
import { h, resolveComponent } from "vue";
import type { ColumnDef } from "@tanstack/vue-table";
import { Button } from "@/components/ui/button";
import { DataTable, DataTableEmpty, type DataTableFeatures } from "@/components/ui/data-table";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import AdminOrderStateBadge from "~/components/admin/AdminOrderStateBadge.vue";
import AdminSearchInput from "~/components/admin/AdminSearchInput.vue";
import AdminAnalyticsStrip from "~/components/admin/AdminAnalyticsStrip.vue";
import { ADMIN_NAV_ICONS } from "~/components/admin/admin-nav-icons";
import { useAdminCancellationList } from "~/composables/admin/useAdminCancellationRequests";
import { ADMIN_PAGE_SIZE } from "~~/shared/schemas/admin-list";
import { CANCELLATION_QUEUE_TABS, type AdminCancellationListItem, type CancellationQueueTab } from "~~/shared/schemas/cancellation-requests";
import { buildCancellationListUrlQuery, parseCancellationListUrl, type CancellationListState } from "~~/shared/utils/cancellation-list-url";
import { formatDateTime } from "~~/shared/utils/format-date";
import { formatPhoneForDisplay, toLocaleDigits } from "~~/shared/utils/locale-digits";
import { localizedPath } from "~~/shared/utils/locale-path";
import { formatToman } from "~~/shared/utils/mega-menu";
import { errorKey } from "~~/shared/utils/shop-settings";
import { waitingAge } from "~~/shared/utils/waiting-age";

// The Cancellation requests queue (admin-cancellation-requests spec "Queue page"): Pending (oldest first, with
// its count), Approved and Rejected (newest decision first), one search box for a phone or an order number, 20
// rows with Previous/Next, all in the URL and written with `replace`. A row opens the order at its request
// panel; the decisions are taken there, never here.
definePageMeta({ permission: "review-cancellation-requests" });

const { t, te, locale } = useI18n();
const route = useRoute();
const router = useRouter();
useHead({ title: () => t("admin.nav.items.cancellationRequests") });

const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const localePath = (path: string) => localizedPath(path, digits.value);

const state = computed(() => parseCancellationListUrl(route.query));
const hasSearch = computed(() => Boolean(state.value.q));
const replaceState = (next: CancellationListState) => router.replace({ query: buildCancellationListUrlQuery(next) });
const setState = (next: Partial<CancellationListState>) => replaceState({ ...state.value, page: 1, ...next });
// "Pending" applies the pending view, whatever search was set before.
const selectFigure = (key: string) => {
  if (key === "pending") replaceState({ ...parseCancellationListUrl({}), tab: "pending" });
};

const searchText = ref(state.value.q ?? "");
watch(() => state.value.q, (value) => (searchText.value = value ?? ""));
const applySearch = useDebounceFn((value: string) => setState({ q: value.trim() || undefined }), 300);
watch(searchText, (value) => {
  if (value.trim() !== (state.value.q ?? "")) applySearch(value);
});

const list = useAdminCancellationList(state);
const total = computed(() => list.data.value?.total ?? 0);
const pendingCount = computed(() => list.data.value?.pendingCount);
watch(
  () => list.data.value,
  (data) => {
    if (data && data.items.length === 0 && data.total > 0 && state.value.page > 1) replaceState({ ...state.value, page: Math.ceil(data.total / ADMIN_PAGE_SIZE) });
  },
);

const tabLabel = (tab: CancellationQueueTab) =>
  tab === "pending" && pendingCount.value !== undefined ? `${t("admin.cancellationRequests.tabs.pending")} (${toLocaleDigits(String(pendingCount.value), digits.value)})` : t(`admin.cancellationRequests.tabs.${tab}`);

const reasonLabel = (reason: string) => {
  const key = `admin.orders.detail.request.reasons.${errorKey(reason)}`;
  return te(key) ? t(key) : reason;
};
const ageLabel = (iso: string) => {
  const { unit, n } = waitingAge(iso, new Date());
  return t(`admin.cancellationRequests.waiting.${unit}`, { n: toLocaleDigits(String(n), digits.value) });
};

// --- the table -------------------------------------------------------------------------------
const NuxtLink = resolveComponent("NuxtLink");
const clamp = "block max-w-56 truncate";
const columns = computed<ColumnDef<DataTableFeatures, AdminCancellationListItem>[]>(() => {
  const base: ColumnDef<DataTableFeatures, AdminCancellationListItem>[] = [
    { id: "requested", header: t("admin.cancellationRequests.columns.requested"), cell: ({ row }) => h("div", { class: "grid gap-0.5 whitespace-nowrap" }, [
      h("time", { datetime: row.original.requestedAt }, formatDateTime(row.original.requestedAt, digits.value)),
      state.value.tab === "pending" ? h("span", { class: "text-muted-foreground text-xs", "data-slot": "waiting-age" }, t("admin.cancellationRequests.waitingLabel", { age: ageLabel(row.original.requestedAt) })) : null,
    ]) },
    {
      id: "order",
      header: t("admin.cancellationRequests.columns.order"),
      cell: ({ row }) => h(NuxtLink, { to: `${localePath(`/admin/orders/${row.original.orderId}`)}#cancellation-request`, class: "font-medium tabular-nums underline-offset-4 hover:underline", "data-request-link": row.original.id }, () => toLocaleDigits(String(row.original.orderNumber), digits.value)),
    },
    {
      id: "customer",
      header: t("admin.cancellationRequests.columns.customer"),
      cell: ({ row }) => h("div", { class: "grid gap-0.5" }, [h("span", { class: "font-medium" }, row.original.purchaserName), h("span", { class: "text-muted-foreground text-xs", dir: "ltr" }, formatPhoneForDisplay(row.original.purchaserPhone, digits.value))]),
    },
    { id: "state", header: t("admin.cancellationRequests.columns.state"), cell: ({ row }) => h(AdminOrderStateBadge, { state: row.original.orderState }) },
    { id: "total", header: t("admin.cancellationRequests.columns.total"), cell: ({ row }) => h("span", { class: "whitespace-nowrap tabular-nums" }, t("admin.orders.amount", { amount: formatToman(row.original.payableTotalToman, digits.value) })) },
    {
      id: "reason",
      header: t("admin.cancellationRequests.columns.reason"),
      cell: ({ row }) => h("div", { class: "grid gap-0.5" }, [h("span", { class: "font-medium" }, reasonLabel(row.original.reason)), row.original.note ? h("span", { class: `${clamp} text-muted-foreground text-xs`, title: row.original.note }, row.original.note) : null]),
    },
  ];
  if (state.value.tab === "pending") return base;
  return [
    ...base,
    { id: "decidedBy", header: t("admin.cancellationRequests.columns.decidedBy"), cell: ({ row }) => row.original.decidedByName ?? "—" },
    { id: "decidedAt", header: t("admin.cancellationRequests.columns.decidedAt"), cell: ({ row }) => (row.original.decidedAt ? h("time", { datetime: row.original.decidedAt, class: "whitespace-nowrap" }, formatDateTime(row.original.decidedAt, digits.value)) : "—") },
    ...(state.value.tab === "rejected"
      ? [{ id: "rejectionReason", header: t("admin.cancellationRequests.columns.rejectionReason"), cell: ({ row }: { row: { original: AdminCancellationListItem } }) => h("span", { class: clamp, title: row.original.rejectionReason ?? undefined }, row.original.rejectionReason ?? "—") } as ColumnDef<DataTableFeatures, AdminCancellationListItem>]
      : []),
  ];
});
</script>

<template>
  <div class="flex flex-col gap-4">
    <AdminPageHeader :title="t('admin.nav.items.cancellationRequests')" :icon="ADMIN_NAV_ICONS['cancellation-requests']" />
    <AdminAnalyticsStrip strip-key="cancellation-requests" :selectable="['pending']" @select="selectFigure" />

    <Tabs :model-value="state.tab" class="gap-4" @update:model-value="(value) => setState({ tab: String(value) as CancellationQueueTab })">
      <div class="overflow-x-auto">
        <TabsList :aria-label="t('admin.cancellationRequests.tabsLabel')">
          <TabsTrigger v-for="tab in CANCELLATION_QUEUE_TABS" :key="tab" :value="tab">{{ tabLabel(tab) }}</TabsTrigger>
        </TabsList>
      </div>

      <div class="flex w-full flex-wrap items-center gap-2" role="search">
        <AdminSearchInput v-model="searchText" class="max-w-xs min-w-48 flex-1" :aria-label="t('admin.cancellationRequests.searchLabel')" :placeholder="t('admin.cancellationRequests.searchPlaceholder')" />
        <Button v-if="hasSearch" type="button" variant="ghost" @click="setState({ q: undefined })">{{ t("admin.cancellationRequests.clearSearch") }}</Button>
      </div>

      <TabsContent :value="state.tab" class="flex flex-col gap-4">
        <div v-if="list.isError.value && !list.data.value" role="alert" class="flex flex-col items-start gap-3 rounded-lg border p-4">
          <p class="text-sm font-medium">{{ t("admin.cancellationRequests.loadError") }}</p>
          <Button type="button" variant="outline" size="sm" @click="list.refetch()">{{ t("admin.shell.retry") }}</Button>
        </div>
        <div v-else-if="list.isPending.value" class="grid gap-2" data-slot="list-loading" aria-busy="true">
          <Skeleton v-for="n in 5" :key="n" class="h-14 w-full" />
        </div>
        <div v-else class="overflow-x-auto" :class="list.isPlaceholderData.value ? 'opacity-60' : undefined">
          <DataTable :columns="columns" :data="list.data.value?.items ?? []" :row-count="total" :page-size="ADMIN_PAGE_SIZE" :page="state.page" @update:page="(next: number) => replaceState({ ...state, page: next })">
            <template #empty>
              <DataTableEmpty v-if="hasSearch" :title="t('admin.cancellationRequests.noResults.title')" :description="t('admin.cancellationRequests.noResults.description')">
                <Button type="button" variant="outline" @click="setState({ q: undefined })">{{ t("admin.cancellationRequests.clearSearch") }}</Button>
              </DataTableEmpty>
              <DataTableEmpty v-else :title="t(`admin.cancellationRequests.empty.${state.tab}`)" description="" />
            </template>
          </DataTable>
        </div>
      </TabsContent>
    </Tabs>
  </div>
</template>
