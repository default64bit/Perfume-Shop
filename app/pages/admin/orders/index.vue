<script setup lang="ts">
import { useDebounceFn } from "@vueuse/core";
import { h, resolveComponent } from "vue";
import type { ColumnDef } from "@tanstack/vue-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable, DataTableEmpty, type DataTableFeatures } from "@/components/ui/data-table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import AdminAnalyticsStrip from "~/components/admin/AdminAnalyticsStrip.vue";
import AdminCheckoutClosedAlert from "~/components/admin/AdminCheckoutClosedAlert.vue";
import AdminDayInput from "~/components/admin/AdminDayInput.vue";
import AdminOrderFlagBadges from "~/components/admin/AdminOrderFlagBadges.vue";
import AdminOrderStateBadge from "~/components/admin/AdminOrderStateBadge.vue";
import AdminSearchInput from "~/components/admin/AdminSearchInput.vue";
import { ADMIN_NAV_ICONS } from "~/components/admin/admin-nav-icons";
import { useAdminOrdersList } from "~/composables/admin/useAdminOrders";
import { useCheckoutStatus } from "~/composables/admin/useAdminShopSettings";
import { ORDER_STATES, type OrderState } from "~~/shared/constants/database-enums";
import { ADMIN_PAGE_SIZE } from "~~/shared/schemas/admin-list";
import { ORDER_FILTER_FLAGS, ORDER_LIST_TABS, type AdminOrderListItem, type OrderFilterFlag, type OrderListTab } from "~~/shared/schemas/admin-orders";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { IconLayoutKanban, IconTable } from "@tabler/icons-vue";
import OrdersBoardPrototype from "~/components/admin/prototype/OrdersBoardPrototype.vue";
import PrototypeVariantBar from "~/components/admin/prototype/PrototypeVariantBar.vue";
import { usePrototypeBoardVariant } from "~/composables/admin/usePrototypeBoardVariant";
import { formatDateTime } from "~~/shared/utils/format-date";
import { formatPhoneForDisplay, toLocaleDigits } from "~~/shared/utils/locale-digits";
import { localizedPath } from "~~/shared/utils/locale-path";
import { formatToman } from "~~/shared/utils/mega-menu";
import { buildOrderListUrlQuery, hasOrderFilters, parseOrderListUrl, type OrderListState } from "~~/shared/utils/order-list-url";

// The admin Orders page (admin-orders spec "Orders list"): the Needs action queue and All, one search box,
// Placed between and Flag filters, all in the URL and written with `replace`, 20 rows with Previous/Next.
// A row is a link to the order's page. Reads are not audited and run no lazy expiry.
definePageMeta({ permission: "view-orders" });

const { t, locale } = useI18n();
const route = useRoute();
const router = useRouter();
useHead({ title: () => t("admin.nav.items.orders") });

const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const localePath = (path: string) => localizedPath(path, digits.value);

const { session } = useAuthSession();
const status = useCheckoutStatus();
const canOpenSettings = computed(() => (session.value?.loggedIn ? (session.value.user?.permissions ?? []) : []).includes("view-shop-settings"));

// The URL is the single source of the page state; every change replaces the history entry.
const state = computed(() => parseOrderListUrl(route.query));
const hasFilters = computed(() => hasOrderFilters(state.value));
const replaceState = (next: OrderListState) => router.replace({ query: buildOrderListUrlQuery(next) });
/** A change of tab, search or filter starts from page 1. */
const setState = (next: Partial<OrderListState>) => replaceState({ ...state.value, page: 1, ...next });
const clearFilters = () => replaceState({ tab: state.value.tab, page: 1 });

const searchText = ref(state.value.q ?? "");
watch(() => state.value.q, (value) => (searchText.value = value ?? ""));
const applySearch = useDebounceFn((value: string) => setState({ q: value.trim() || undefined }), 300);
watch(searchText, (value) => {
  if (value.trim() !== (state.value.q ?? "")) applySearch(value);
});

const list = useAdminOrdersList(state);
const total = computed(() => list.data.value?.total ?? 0);
const needsActionCount = computed(() => list.data.value?.needsActionCount);
// A page past the end moves to the last page (the server answers 200 with no rows).
watch(
  () => list.data.value,
  (data) => {
    if (data && data.items.length === 0 && data.total > 0 && state.value.page > 1) replaceState({ ...state.value, page: Math.ceil(data.total / ADMIN_PAGE_SIZE) });
  },
);

// The strip is hidden on the page's empty state ("No orders yet"); its figures never follow the tab, search or filters.
const noOrdersYet = computed(() => !list.isPending.value && !list.isError.value && state.value.tab === "all" && !hasFilters.value && total.value === 0);
// "Awaiting processing" applies the All tab with state Paid, whatever was set before.
const selectFigure = (key: string) => {
  if (key === "awaitingProcessing") replaceState({ tab: "all", state: "paid", page: 1 });
};

const tabLabel = (tab: OrderListTab) =>
  tab === "needs-action" && needsActionCount.value !== undefined ? `${t("admin.orders.tabs.needsAction")} (${toLocaleDigits(String(needsActionCount.value), digits.value)})` : t(`admin.orders.tabs.${tab === "all" ? "all" : "needsAction"}`);

const ANY = "any";
const camel = (value: string) => value.replace(/[-_]([a-z])/g, (_, letter: string) => letter.toUpperCase());

// PROTOTYPE (throwaway, branch prototype/admin-orders-board): Table | Board switch, held in memory.
const view = ref<"table" | "board">("board");
const boardVariant = usePrototypeBoardVariant();
const protoCanFulfill = ref(true);
const chooseView = (next: unknown) => {
  if (next === "table" || next === "board") view.value = next;
};
const selectedToggle = "data-[state=on]:bg-primary data-[state=on]:text-primary-foreground data-[state=on]:hover:bg-primary/90 data-[state=on]:hover:text-primary-foreground";

// --- the table -------------------------------------------------------------------------------
const NuxtLink = resolveComponent("NuxtLink");
const paymentLabel = (item: AdminOrderListItem) => {
  const [first, second] = item.paymentSources;
  if (!first) return "—";
  return t(`admin.orders.payment.${second ? "walletBank" : first}`);
};
const columns = computed<ColumnDef<DataTableFeatures, AdminOrderListItem>[]>(() => [
  {
    id: "order",
    header: t("admin.orders.columns.order"),
    cell: ({ row }) => h(NuxtLink, { to: localePath(`/admin/orders/${row.original.id}`), class: "font-medium tabular-nums underline-offset-4 hover:underline", "data-order-link": row.original.id }, () => toLocaleDigits(String(row.original.orderNumber), digits.value)),
  },
  { id: "placed", header: t("admin.orders.columns.placed"), cell: ({ row }) => h("time", { datetime: row.original.createdAt, class: "whitespace-nowrap" }, formatDateTime(row.original.createdAt, digits.value)) },
  {
    id: "customer",
    header: t("admin.orders.columns.customer"),
    cell: ({ row }) => {
      const order = row.original;
      return h("div", { class: "grid gap-0.5" }, [
        h("span", { class: "flex flex-wrap items-center gap-2" }, [h("span", { class: "font-medium" }, order.purchaserName), order.purchaserDisabled ? h(Badge, { variant: "secondary" }, () => t("admin.orders.disabled")) : null]),
        h("span", { class: "text-muted-foreground text-xs", dir: "ltr" }, formatPhoneForDisplay(order.purchaserPhone, digits.value)),
      ]);
    },
  },
  { id: "items", header: t("admin.orders.columns.items"), cell: ({ row }) => h("span", { class: "tabular-nums" }, toLocaleDigits(String(row.original.itemCount), digits.value)) },
  { id: "total", header: t("admin.orders.columns.total"), cell: ({ row }) => h("span", { class: "whitespace-nowrap tabular-nums" }, t("admin.orders.amount", { amount: formatToman(row.original.payableTotalToman, digits.value) })) },
  { id: "payment", header: t("admin.orders.columns.payment"), cell: ({ row }) => h("span", { class: "whitespace-nowrap" }, paymentLabel(row.original)) },
  { id: "state", header: t("admin.orders.columns.state"), cell: ({ row }) => h(AdminOrderStateBadge, { state: row.original.state }) },
  {
    id: "flags",
    header: t("admin.orders.columns.flags"),
    cell: ({ row }) => h(AdminOrderFlagBadges, { flags: row.original.flags }),
  },
]);
</script>

<template>
  <div class="flex flex-col gap-4">
    <AdminCheckoutClosedAlert v-if="status.data.value && !status.data.value.deliveryConfigured" :link="canOpenSettings" />
    <AdminPageHeader :title="t('admin.nav.items.orders')" :icon="ADMIN_NAV_ICONS.orders" />
    <AdminAnalyticsStrip v-if="!noOrdersYet" strip-key="orders" :selectable="['awaitingProcessing']" @select="selectFigure" />

    <Tabs :model-value="state.tab" class="gap-4" @update:model-value="(value) => setState({ tab: String(value) as OrderListTab, state: undefined })">
      <div v-if="view === 'table'" class="overflow-x-auto">
        <TabsList :aria-label="t('admin.orders.tabsLabel')">
          <TabsTrigger v-for="tab in ORDER_LIST_TABS" :key="tab" :value="tab">{{ tabLabel(tab) }}</TabsTrigger>
        </TabsList>
      </div>

      <div class="flex w-full flex-wrap items-center gap-2" role="search">
        <AdminSearchInput v-model="searchText" class="max-w-xs min-w-48 flex-1" :aria-label="t('admin.orders.searchLabel')" :placeholder="t('admin.orders.searchPlaceholder')" />
        <Select v-if="view === 'table' && state.tab === 'all'" :model-value="state.state ?? ANY" @update:model-value="(value) => setState({ state: value === ANY ? undefined : (String(value) as OrderState) })">
          <SelectTrigger class="w-48" :aria-label="t('admin.orders.filters.state')"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem :value="ANY">{{ t("admin.orders.filters.anyState") }}</SelectItem>
            <SelectItem v-for="option in ORDER_STATES" :key="option" :value="option">{{ t(`admin.orders.states.${camel(option)}`) }}</SelectItem>
          </SelectContent>
        </Select>
        <div role="group" :aria-label="t('admin.orders.filters.placedBetween')" class="flex flex-wrap items-center gap-1">
          <AdminDayInput :model-value="state.from" :label="t('admin.orders.filters.from')" :placeholder="t('admin.orders.filters.from')" :clear-label="t('admin.orders.filters.clearFrom')" @update:model-value="(value) => setState({ from: value || undefined })" />
          <AdminDayInput :model-value="state.to" :label="t('admin.orders.filters.to')" :placeholder="t('admin.orders.filters.to')" :clear-label="t('admin.orders.filters.clearTo')" @update:model-value="(value) => setState({ to: value || undefined })" />
        </div>
        <Select :model-value="state.flag ?? ANY" @update:model-value="(value) => setState({ flag: value === ANY ? undefined : (String(value) as OrderFilterFlag) })">
          <SelectTrigger class="w-52" :aria-label="t('admin.orders.filters.flag')"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem :value="ANY">{{ t("admin.orders.filters.anyFlag") }}</SelectItem>
            <SelectItem v-for="option in ORDER_FILTER_FLAGS" :key="option" :value="option">{{ t(`admin.orders.flags.${camel(option)}`) }}</SelectItem>
          </SelectContent>
        </Select>
        <Button v-if="hasFilters" type="button" variant="ghost" @click="clearFilters">{{ t("admin.orders.clearFilters") }}</Button>
        <ToggleGroup type="single" variant="outline" class="ms-auto shrink-0" :aria-label="t('admin.listView.label')" :model-value="view" @update:model-value="chooseView">
          <ToggleGroupItem value="table" :class="selectedToggle"><IconTable aria-hidden="true" />{{ t("admin.listView.table") }}</ToggleGroupItem>
          <ToggleGroupItem value="board" :class="selectedToggle"><IconLayoutKanban aria-hidden="true" />{{ locale === "en" ? "Board" : "تابلو" }}</ToggleGroupItem>
        </ToggleGroup>
      </div>

      <OrdersBoardPrototype v-if="view === 'board'" :variant="boardVariant" :can-fulfill="protoCanFulfill" :q="state.q" :flag="state.flag" />

      <TabsContent v-if="view === 'table'" :value="state.tab" class="flex flex-col gap-4">
        <div v-if="list.isError.value && !list.data.value" role="alert" class="flex flex-col items-start gap-3 rounded-lg border p-4">
          <p class="text-sm font-medium">{{ t("admin.orders.loadError") }}</p>
          <Button type="button" variant="outline" size="sm" @click="list.refetch()">{{ t("admin.shell.retry") }}</Button>
        </div>
        <div v-else-if="list.isPending.value" class="grid gap-2" data-slot="list-loading" aria-busy="true">
          <Skeleton v-for="n in 5" :key="n" class="h-14 w-full" />
        </div>
        <div v-else class="overflow-x-auto" :class="list.isPlaceholderData.value ? 'opacity-60' : undefined">
          <DataTable :columns="columns" :data="list.data.value?.items ?? []" :row-count="total" :page-size="ADMIN_PAGE_SIZE" :scroll-label="t('admin.orders.tabsLabel')" :page="state.page" @update:page="(next: number) => replaceState({ ...state, page: next })">
            <template #empty>
              <DataTableEmpty v-if="hasFilters" :title="t('admin.orders.noResults.title')" :description="t('admin.orders.noResults.description')">
                <Button type="button" variant="outline" @click="clearFilters">{{ t("admin.orders.clearFilters") }}</Button>
              </DataTableEmpty>
              <DataTableEmpty v-else :title="t(state.tab === 'needs-action' ? 'admin.orders.empty.needsAction' : 'admin.orders.empty.all')" description="" />
            </template>
          </DataTable>
        </div>
      </TabsContent>
    </Tabs>
    <PrototypeVariantBar v-if="view === 'board'" v-model:can-fulfill="protoCanFulfill" />
  </div>
</template>
