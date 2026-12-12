<script setup lang="ts">
import { IconChevronDown } from "@tabler/icons-vue";
import { useDebounceFn } from "@vueuse/core";
import { h, resolveComponent } from "vue";
import type { ColumnDef } from "@tanstack/vue-table";
import { toast } from "vue-sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable, DataTableEmpty, type DataTableFeatures } from "@/components/ui/data-table";
import DataTablePagination from "@/components/ui/data-table/DataTablePagination.vue";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import AdminAnalyticsStrip from "~/components/admin/AdminAnalyticsStrip.vue";
import { ADMIN_NAV_ICONS } from "~/components/admin/admin-nav-icons";
import AdminOrderStateBadge from "~/components/admin/AdminOrderStateBadge.vue";
import AdminReconciliationBulkDialog from "~/components/admin/AdminReconciliationBulkDialog.vue";
import AdminReconciliationSheet from "~/components/admin/AdminReconciliationSheet.vue";
import AdminReconciliationTypeBadge from "~/components/admin/AdminReconciliationTypeBadge.vue";
import AdminSearchInput from "~/components/admin/AdminSearchInput.vue";
import { useReconciliationCase, useReconciliationList } from "~/composables/admin/useAdminReconciliation";
import { RECONCILIATION_REASONS, type OrderState } from "~~/shared/constants/database-enums";
import { ADMIN_PAGE_SIZE } from "~~/shared/schemas/admin-list";
import { RECONCILIATION_SUBJECTS, RECONCILIATION_TABS, isNeedsReview, type ReconciliationListItem, type ReconciliationReason, type ReconciliationSubjectFilter, type ReconciliationTab } from "~~/shared/schemas/admin-reconciliation";
import { parseApiError } from "~~/shared/utils/api-error-client";
import { formatDateTime } from "~~/shared/utils/format-date";
import { formatPhoneForDisplay, toLocaleDigits } from "~~/shared/utils/locale-digits";
import { localizedPath } from "~~/shared/utils/locale-path";
import { formatToman } from "~~/shared/utils/mega-menu";
import { buildReconciliationListUrlQuery, parseReconciliationListUrl, type ReconciliationListState } from "~~/shared/utils/reconciliation-list-url";
import { waitingAge } from "~~/shared/utils/waiting-age";

// The Payment reconciliation queue (admin-payment-reconciliation spec "Queue page"): Open (the cases that may have kept
// money first, and below them a collapsed "Likely returned automatically" group that can be closed in bulk) and
// Resolved; Case type and Subject filters; one search box for a phone, an order number, a provider ref ID or an
// authority; 20 rows with Previous/Next; all of it in the URL, written with `replace`. A row opens the case Sheet,
// which a `case` parameter also opens directly. The page never calls the payment provider: checking stays manual in
// the merchant portal.
definePageMeta({ permission: "view-payment-reconciliation" });

const { t, te, locale } = useI18n();
const route = useRoute();
const router = useRouter();
const { session } = useAuthSession();
useHead({ title: () => t("admin.nav.items.paymentReconciliation") });

const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const localePath = (path: string) => localizedPath(path, digits.value);
const permissions = computed(() => (session.value?.loggedIn ? (session.value.user?.permissions ?? []) : []));
const canResolve = computed(() => permissions.value.includes("resolve-payment-reconciliation"));
const canOpenOrders = computed(() => permissions.value.includes("view-orders"));
const canOpenWallets = computed(() => permissions.value.includes("view-wallets"));

const state = computed(() => parseReconciliationListUrl(route.query));
const hasFilters = computed(() => Boolean(state.value.q || state.value.type || state.value.subject !== "all"));
const replaceState = (next: ReconciliationListState) => router.replace({ query: buildReconciliationListUrlQuery(next) });
const setState = (next: Partial<ReconciliationListState>) => replaceState({ ...state.value, page: 1, ...next });
// "Needs review" applies the Open tab, whatever filters were set before.
const selectFigure = (key: string) => {
  if (key === "needsReview") void replaceState({ ...parseReconciliationListUrl({}), tab: "open" });
};
const clearFilters = () => {
  const { type: _type, q: _q, ...rest } = state.value;
  void replaceState({ ...rest, subject: "all", page: 1 });
};

const searchText = ref(state.value.q ?? "");
watch(() => state.value.q, (value) => (searchText.value = value ?? ""));
const applySearch = useDebounceFn((value: string) => setState({ q: value.trim() || undefined }), 300);
watch(searchText, (value) => {
  if (value.trim() !== (state.value.q ?? "")) applySearch(value);
});

const list = useReconciliationList(state);
const total = computed(() => list.data.value?.total ?? 0);
const needsReviewCount = computed(() => list.data.value?.needsReviewCount);
const items = computed(() => list.data.value?.items ?? []);
const reviewRows = computed(() => items.value.filter((row) => isNeedsReview(row.reason, row.provider)));
const lowRiskRows = computed(() => items.value.filter((row) => !isNeedsReview(row.reason, row.provider)));
watch(
  () => list.data.value,
  (data) => {
    if (data && data.items.length === 0 && data.total > 0 && state.value.page > 1) replaceState({ ...state.value, page: Math.ceil(data.total / ADMIN_PAGE_SIZE) });
  },
);

const tabLabel = (tab: ReconciliationTab) =>
  tab === "open" && needsReviewCount.value !== undefined ? `${t("admin.reconciliation.tabs.open")} (${toLocaleDigits(String(needsReviewCount.value), digits.value)})` : t(`admin.reconciliation.tabs.${tab}`);
const camel = (value: string) => value.replace(/_(\w)/g, (_, c: string) => c.toUpperCase());
const num = (value: number | string) => toLocaleDigits(String(value), digits.value);
const ageLabel = (iso: string) => {
  const { unit, n } = waitingAge(iso, new Date());
  return t(`admin.cancellationRequests.waiting.${unit}`, { n: num(n) });
};

// --- the case Sheet --------------------------------------------------------------------------------
const caseId = computed(() => state.value.case);
const sheetOpen = computed(() => Boolean(caseId.value));
const detail = useReconciliationCase(caseId);
const caseMissing = computed(() => detail.isError.value && parseApiError(detail.error.value).status === 404);
const openCase = (id: string) => router.replace({ query: buildReconciliationListUrlQuery({ ...state.value, case: id }) });
const closeCase = () => {
  const { case: _case, ...rest } = state.value;
  void replaceState(rest);
};
// Focus returns to the row (or the group toggle) the Sheet was opened from.
const lastOpener = ref<string | null>(null);
function restoreFocus(event: Event) {
  const target = lastOpener.value ? document.querySelector<HTMLElement>(`[data-case-open="${lastOpener.value}"]`) : null;
  if (!target) return;
  event.preventDefault();
  target.focus();
}
const openFromRow = (id: string) => {
  lastOpener.value = id;
  void openCase(id);
};

// --- selection and bulk ----------------------------------------------------------------------------
const lowOpen = ref(false);
const selected = ref<string[]>([]);
const bulkOpen = ref(false);
watch([() => state.value.tab, () => state.value.page, () => state.value.type, () => state.value.subject, () => state.value.q], () => (selected.value = []));
// A refetch may have closed some of the selected cases: keep only those still listed.
watch(lowRiskRows, (rows) => (selected.value = selected.value.filter((id) => rows.some((row) => row.id === id))));
const allSelected = computed(() => lowRiskRows.value.length > 0 && selected.value.length === lowRiskRows.value.length);
const toggleAll = () => (selected.value = allSelected.value ? [] : lowRiskRows.value.map((row) => row.id));
const toggleOne = (id: string) => (selected.value = selected.value.includes(id) ? selected.value.filter((value) => value !== id) : [...selected.value, id]);
const bulkDone = () => (selected.value = []);

// --- the table -------------------------------------------------------------------------------------
const NuxtLink = resolveComponent("NuxtLink");
const shortAuthority = (authority: string) => (authority.length > 14 ? `${authority.slice(0, 6)}…${authority.slice(-6)}` : authority);
async function copyAuthority(authority: string) {
  try {
    await navigator.clipboard.writeText(authority);
    toast.success(t("admin.reconciliation.columns.copied"));
  } catch {
    toast.error(t("admin.reconciliation.sheet.copyFailed"));
  }
}
const stop = (event: Event) => event.stopPropagation();

type Group = "review" | "low" | "resolved";
const columnsFor = (group: Group): ColumnDef<DataTableFeatures, ReconciliationListItem>[] => {
  const base: ColumnDef<DataTableFeatures, ReconciliationListItem>[] = [];
  if (group === "low" && canResolve.value) {
    base.push({
      id: "select",
      header: () => h("input", { type: "checkbox", class: "accent-primary size-4", checked: allSelected.value, "aria-label": t("admin.reconciliation.bulk.selectAll"), "data-slot": "case-select-all", onChange: toggleAll, onClick: stop }),
      cell: ({ row }) => h("input", { type: "checkbox", class: "accent-primary size-4", checked: selected.value.includes(row.original.id), "aria-label": t("admin.reconciliation.bulk.selectOne", { type: t(`admin.reconciliation.types.${camel(row.original.reason)}`), amount: formatToman(row.original.expectedAmountToman, digits.value) }), "data-case-select": row.original.id, onChange: () => toggleOne(row.original.id), onClick: stop }),
    });
  }
  base.push(
    {
      id: "type",
      header: t("admin.reconciliation.columns.type"),
      cell: ({ row }) => h("button", { type: "button", class: "focus-visible:ring-ring/50 rounded-md text-start outline-none focus-visible:ring-3", "data-case-open": row.original.id, "aria-label": t("admin.reconciliation.columns.open", { type: t(`admin.reconciliation.types.${camel(row.original.reason)}`) }), onClick: (event: Event) => { stop(event); openFromRow(row.original.id); } }, [h(AdminReconciliationTypeBadge, { reason: row.original.reason, provider: row.original.provider })]),
    },
    {
      id: "opened",
      header: t("admin.reconciliation.columns.opened"),
      cell: ({ row }) => h("div", { class: "grid gap-0.5 whitespace-nowrap" }, [
        h("time", { datetime: row.original.openedAt }, formatDateTime(row.original.openedAt, digits.value)),
        group !== "resolved" ? h("span", { class: "text-muted-foreground text-xs", "data-slot": "case-age" }, t("admin.reconciliation.columns.waiting", { age: ageLabel(row.original.openedAt) })) : null,
      ]),
    },
    {
      id: "subject",
      header: t("admin.reconciliation.columns.subject"),
      cell: ({ row }) => {
        const subject = row.original.subject;
        const label = subject.kind === "order" ? t("admin.reconciliation.subject.order", { number: num(subject.orderNumber) }) : t("admin.reconciliation.subject.topup");
        const to = subject.kind === "order" ? (canOpenOrders.value ? localePath(`/admin/orders/${subject.orderId}`) : null) : canOpenWallets.value ? localePath(`/admin/wallets/${row.original.customer.userId}`) : null;
        return to ? h(NuxtLink, { to, class: "font-medium whitespace-nowrap underline-offset-4 hover:underline", onClick: stop }, () => label) : h("span", { class: "font-medium whitespace-nowrap" }, label);
      },
    },
    {
      id: "customer",
      header: t("admin.reconciliation.columns.customer"),
      cell: ({ row }) => h("div", { class: "grid gap-0.5" }, [row.original.customer.name ? h("span", { class: "font-medium" }, row.original.customer.name) : null, h("span", { class: "text-muted-foreground text-xs", dir: "ltr" }, formatPhoneForDisplay(row.original.customer.phone, digits.value))]),
    },
    { id: "expected", header: t("admin.reconciliation.columns.expected"), cell: ({ row }) => h("span", { class: "whitespace-nowrap tabular-nums" }, t("admin.orders.amount", { amount: formatToman(row.original.expectedAmountToman, digits.value) })) },
    {
      id: "authority",
      header: t("admin.reconciliation.columns.authority"),
      cell: ({ row }) =>
        row.original.authority
          ? h("div", { class: "flex items-center gap-2" }, [
              h("code", { class: "font-mono text-xs", dir: "ltr", title: row.original.authority }, shortAuthority(row.original.authority)),
              h(Button, { type: "button", variant: "ghost", size: "xs", "aria-label": t("admin.reconciliation.columns.copyAuthority"), onClick: (event: Event) => { stop(event); void copyAuthority(row.original.authority!); } }, () => t("admin.reconciliation.columns.copy")),
            ])
          : "—",
    },
    {
      id: "state",
      header: t("admin.reconciliation.columns.state"),
      cell: ({ row }) =>
        row.original.subject.kind === "order"
          ? h(AdminOrderStateBadge, { state: row.original.subjectState as OrderState })
          : h(Badge, { variant: "outline" }, () => (te(`admin.reconciliation.topupStates.${row.original.subjectState}`) ? t(`admin.reconciliation.topupStates.${row.original.subjectState}`) : row.original.subjectState)),
    },
  );
  if (group !== "resolved") return base;
  return [
    ...base,
    { id: "resolution", header: t("admin.reconciliation.columns.resolution"), cell: ({ row }) => (row.original.resolution ? t(`admin.reconciliation.resolutions.${camel(row.original.resolution)}`) : "—") },
    { id: "confirmed", header: t("admin.reconciliation.columns.confirmed"), cell: ({ row }) => (row.original.confirmedAmountToman !== null ? h("span", { class: "whitespace-nowrap tabular-nums" }, t("admin.orders.amount", { amount: formatToman(row.original.confirmedAmountToman, digits.value) })) : "—") },
    { id: "resolvedBy", header: t("admin.reconciliation.columns.resolvedBy"), cell: ({ row }) => row.original.resolvedByName ?? "—" },
    { id: "resolvedAt", header: t("admin.reconciliation.columns.resolvedAt"), cell: ({ row }) => (row.original.resolvedAt ? h("time", { datetime: row.original.resolvedAt, class: "whitespace-nowrap" }, formatDateTime(row.original.resolvedAt, digits.value)) : "—") },
  ];
};
const reviewColumns = computed(() => columnsFor("review"));
const lowColumns = computed(() => columnsFor("low"));
const resolvedColumns = computed(() => columnsFor("resolved"));

// The Open tab pages both groups together, so its one Previous/Next bar joins the last table that is showing (the
// low-risk one when it is open and has rows, else the needs-review one); with neither on screen it stands alone.
const pagerIn = computed<"review" | "low" | null>(() => (lowOpen.value && lowRiskRows.value.length ? "low" : reviewRows.value.length ? "review" : null));
const range = computed(() => ({ from: (state.value.page - 1) * ADMIN_PAGE_SIZE + 1, to: Math.min(state.value.page * ADMIN_PAGE_SIZE, total.value) }));
const typeLabel = (reason: ReconciliationReason) => t(`admin.reconciliation.types.${camel(reason)}`);
const subjectLabel = (value: ReconciliationSubjectFilter) => t(`admin.reconciliation.filters.subjects.${value}`);
</script>

<template>
  <div class="flex flex-col gap-4">
    <AdminPageHeader :title="t('admin.nav.items.paymentReconciliation')" :icon="ADMIN_NAV_ICONS['payment-reconciliation']" />
    <AdminAnalyticsStrip strip-key="payment-reconciliation" :selectable="['needsReview']" @select="selectFigure" />

    <Tabs :model-value="state.tab" class="gap-4" @update:model-value="(value) => setState({ tab: String(value) as ReconciliationTab })">
      <div class="overflow-x-auto">
        <TabsList :aria-label="t('admin.reconciliation.tabsLabel')">
          <TabsTrigger v-for="tab in RECONCILIATION_TABS" :key="tab" :value="tab">{{ tabLabel(tab) }}</TabsTrigger>
        </TabsList>
      </div>

      <div class="flex w-full flex-wrap items-center gap-2" role="search">
        <AdminSearchInput v-model="searchText" class="max-w-sm min-w-48 flex-1" :aria-label="t('admin.reconciliation.searchLabel')" :placeholder="t('admin.reconciliation.searchPlaceholder')" />
        <Select :model-value="state.type ?? 'all'" @update:model-value="(value) => setState({ type: value === 'all' ? undefined : (String(value) as ReconciliationReason) })">
          <SelectTrigger class="w-48" :aria-label="t('admin.reconciliation.filters.type')" data-slot="filter-type"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{{ t("admin.reconciliation.filters.typeAll") }}</SelectItem>
            <SelectItem v-for="reason in RECONCILIATION_REASONS" :key="reason" :value="reason">{{ typeLabel(reason) }}</SelectItem>
          </SelectContent>
        </Select>
        <Select :model-value="state.subject" @update:model-value="(value) => setState({ subject: String(value) as ReconciliationSubjectFilter })">
          <SelectTrigger class="w-40" :aria-label="t('admin.reconciliation.filters.subject')" data-slot="filter-subject"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem v-for="subject in RECONCILIATION_SUBJECTS" :key="subject" :value="subject">{{ subjectLabel(subject) }}</SelectItem>
          </SelectContent>
        </Select>
        <Button v-if="hasFilters" type="button" variant="ghost" data-slot="clear-filters" @click="clearFilters">{{ t("admin.reconciliation.clearFilters") }}</Button>
      </div>

      <TabsContent :value="state.tab" class="flex flex-col gap-4">
        <div v-if="list.isError.value && !list.data.value" role="alert" class="flex flex-col items-start gap-3 rounded-lg border p-4">
          <p class="text-sm font-medium">{{ t("admin.reconciliation.loadError") }}</p>
          <Button type="button" variant="outline" size="sm" @click="list.refetch()">{{ t("admin.shell.retry") }}</Button>
        </div>
        <div v-else-if="list.isPending.value" class="grid gap-2" data-slot="list-loading" aria-busy="true">
          <Skeleton v-for="n in 5" :key="n" class="h-14 w-full" />
        </div>

        <!-- Open: needs review first, the likely-returned-automatically group below -->
        <div v-else-if="state.tab === 'open'" class="flex flex-col gap-4" :class="list.isPlaceholderData.value ? 'opacity-60' : undefined">
          <section class="flex flex-col gap-2" data-slot="needs-review" aria-labelledby="needs-review-title">
            <h2 id="needs-review-title" class="text-sm font-semibold">{{ t("admin.reconciliation.needsReview.title") }}</h2>
            <div v-if="reviewRows.length" class="overflow-x-auto">
              <DataTable :columns="reviewColumns" :data="reviewRows" :page-size="ADMIN_PAGE_SIZE" clickable-rows @row-click="(row: ReconciliationListItem) => openFromRow(row.id)">
                <template v-if="pagerIn === 'review'" #footer>
                  <DataTablePagination :from="range.from" :to="range.to" :total="total" :can-previous="state.page > 1" :can-next="state.page * ADMIN_PAGE_SIZE < total" @previous="replaceState({ ...state, page: state.page - 1 })" @next="replaceState({ ...state, page: state.page + 1 })" />
                </template>
              </DataTable>
            </div>
            <div v-else-if="hasFilters" class="rounded-md border"><DataTableEmpty :title="t('admin.reconciliation.noResults.title')" :description="t('admin.reconciliation.noResults.description')"><Button type="button" variant="outline" @click="clearFilters">{{ t("admin.reconciliation.clearFilters") }}</Button></DataTableEmpty></div>
            <div v-else class="rounded-md border"><DataTableEmpty :title="t('admin.reconciliation.empty.open')" :description="t('admin.reconciliation.empty.openHint')" /></div>
          </section>

          <section v-if="lowRiskRows.length || (list.data.value?.lowRiskCount ?? 0) > 0" class="flex flex-col gap-2" data-slot="low-risk">
            <h2 class="text-sm font-semibold">
              <button type="button" class="focus-visible:ring-ring/50 flex items-center gap-2 rounded-md outline-none focus-visible:ring-3" :aria-expanded="lowOpen" aria-controls="low-risk-panel" data-slot="low-risk-toggle" @click="lowOpen = !lowOpen">
                <IconChevronDown class="size-4 transition-transform motion-reduce:transition-none" :class="lowOpen ? undefined : '-rotate-90 rtl:rotate-90'" aria-hidden="true" />
                {{ t("admin.reconciliation.lowRisk.title", { count: num(list.data.value?.lowRiskCount ?? 0) }) }}
              </button>
            </h2>
            <div id="low-risk-panel" :hidden="!lowOpen" class="flex flex-col gap-2">
              <template v-if="lowOpen">
                <p class="text-muted-foreground text-sm">{{ t("admin.reconciliation.lowRisk.hint") }}</p>
                <div v-if="selected.length" class="bg-muted/50 flex flex-wrap items-center gap-3 rounded-md p-2" role="status" data-slot="bulk-bar">
                  <span class="text-sm">{{ t("admin.reconciliation.bulk.selected", { count: num(selected.length) }) }}</span>
                  <Button type="button" size="sm" data-slot="bulk-open" @click="bulkOpen = true">{{ t("admin.reconciliation.bulk.action") }}</Button>
                  <Button type="button" size="sm" variant="ghost" @click="selected = []">{{ t("admin.reconciliation.bulk.clear") }}</Button>
                </div>
                <div v-if="lowRiskRows.length" class="overflow-x-auto">
                  <DataTable :columns="lowColumns" :data="lowRiskRows" :page-size="ADMIN_PAGE_SIZE" clickable-rows @row-click="(row: ReconciliationListItem) => openFromRow(row.id)">
                    <template v-if="pagerIn === 'low'" #footer>
                      <DataTablePagination :from="range.from" :to="range.to" :total="total" :can-previous="state.page > 1" :can-next="state.page * ADMIN_PAGE_SIZE < total" @previous="replaceState({ ...state, page: state.page - 1 })" @next="replaceState({ ...state, page: state.page + 1 })" />
                    </template>
                  </DataTable>
                </div>
                <p v-else class="text-muted-foreground text-sm" data-slot="low-risk-empty">{{ t("admin.reconciliation.lowRisk.emptyPage") }}</p>
              </template>
            </div>
          </section>

          <DataTablePagination v-if="total > 0 && pagerIn === null" class="rounded-md border" :from="range.from" :to="range.to" :total="total" :can-previous="state.page > 1" :can-next="state.page * ADMIN_PAGE_SIZE < total" @previous="replaceState({ ...state, page: state.page - 1 })" @next="replaceState({ ...state, page: state.page + 1 })" />
        </div>

        <!-- Resolved -->
        <div v-else class="overflow-x-auto" :class="list.isPlaceholderData.value ? 'opacity-60' : undefined">
          <DataTable :columns="resolvedColumns" :data="items" :row-count="total" :page-size="ADMIN_PAGE_SIZE" :page="state.page" clickable-rows @update:page="(next: number) => replaceState({ ...state, page: next })" @row-click="(row: ReconciliationListItem) => openFromRow(row.id)">
            <template #empty>
              <DataTableEmpty v-if="hasFilters" :title="t('admin.reconciliation.noResults.title')" :description="t('admin.reconciliation.noResults.description')">
                <Button type="button" variant="outline" @click="clearFilters">{{ t("admin.reconciliation.clearFilters") }}</Button>
              </DataTableEmpty>
              <DataTableEmpty v-else :title="t('admin.reconciliation.empty.resolved')" description="" />
            </template>
          </DataTable>
        </div>
      </TabsContent>
    </Tabs>

    <AdminReconciliationSheet
      :open="sheetOpen"
      :detail="detail.data.value ?? null"
      :loading="detail.isPending.value && sheetOpen"
      :missing="caseMissing"
      :failed="detail.isError.value && !caseMissing"
      :can-open-orders="canOpenOrders"
      :can-open-wallets="canOpenWallets"
      @close="closeCase"
      @retry="detail.refetch()"
      @open="openCase"
      @close-auto-focus="restoreFocus"
    />
    <AdminReconciliationBulkDialog v-model:open="bulkOpen" :case-ids="selected" @done="bulkDone" />
  </div>
</template>
