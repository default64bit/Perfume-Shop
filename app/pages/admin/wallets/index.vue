<script setup lang="ts">
import { useDebounceFn } from "@vueuse/core";
import { h, resolveComponent } from "vue";
import type { ColumnDef } from "@tanstack/vue-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { DataTable, DataTableEmpty, type DataTableFeatures } from "@/components/ui/data-table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { ADMIN_NAV_ICONS } from "~/components/admin/admin-nav-icons";
import AdminSearchInput from "~/components/admin/AdminSearchInput.vue";
import { useAdminWalletsList } from "~/composables/admin/useAdminWallets";
import { ADMIN_PAGE_SIZE } from "~~/shared/schemas/admin-list";
import { WALLET_LIST_FILTERS, type AdminWalletRow } from "~~/shared/schemas/admin-wallets";
import { formatDateTime } from "~~/shared/utils/format-date";
import { formatPhoneForDisplay, toLocaleDigits } from "~~/shared/utils/locale-digits";
import { localizedPath } from "~~/shared/utils/locale-path";
import { formatToman } from "~~/shared/utils/mega-menu";
import { buildWalletListUrlQuery, parseWalletListUrl, type WalletListState } from "~~/shared/utils/wallet-list-url";

// The admin Wallets list (admin-wallets spec): the shop-wide totals, a server-driven table with
// search and the Show filter in the URL, and Previous/Next pages. A row opens the wallet detail.
definePageMeta({ permission: "view-wallets" });

const { t, locale } = useI18n();
const route = useRoute();
const router = useRouter();
useHead({ title: () => t("admin.nav.items.wallets") });

const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const localePath = (path: string) => localizedPath(path, digits.value);

// The URL is the single source of the list state; every change replaces the history entry.
const state = computed(() => parseWalletListUrl(route.query));
const hasFilters = computed(() => Boolean(state.value.q || state.value.filter));
const replaceState = (next: WalletListState) => router.replace({ query: buildWalletListUrlQuery(next) });
const setState = (next: Partial<WalletListState>) => replaceState({ ...state.value, page: 1, ...next });
const clearFilters = () => router.replace({ query: {} });

const searchText = ref(state.value.q ?? "");
watch(() => state.value.q, (value) => (searchText.value = value ?? ""));
const applySearch = useDebounceFn((value: string) => setState({ q: value.trim() || undefined }), 300);
watch(searchText, (value) => {
  if (value.trim() !== (state.value.q ?? "")) applySearch(value);
});

const list = useAdminWalletsList(state);
const total = computed(() => list.data.value?.total ?? 0);
// A page past the end moves to the last page (the server answers 200 with no rows).
watch(
  () => list.data.value,
  (data) => {
    if (data && data.items.length === 0 && data.total > 0 && state.value.page > 1) replaceState({ ...state.value, page: Math.ceil(data.total / ADMIN_PAGE_SIZE) });
  },
);

const ALL = "all";
const money = (amount: number) => t("admin.wallets.amount", { amount: formatToman(amount, digits.value) });
// The list's own search, filter and page ride along, so the detail page's Wallets crumb returns here as it was left.
const detailPath = (row: AdminWalletRow) => {
  const query = new URLSearchParams(buildWalletListUrlQuery(state.value)).toString();
  return localePath(`/admin/wallets/${row.userId}${query ? `?${query}` : ""}`);
};
const openWallet = (row: AdminWalletRow) => navigateTo(detailPath(row));

const NuxtLink = resolveComponent("NuxtLink");
const nameOf = (row: AdminWalletRow) => [row.givenName, row.familyName].filter(Boolean).join(" ") || t("admin.wallets.noName");
const numberCell = (value: number) => h("span", { class: "tabular-nums whitespace-nowrap" }, money(value));

const columns = computed<ColumnDef<DataTableFeatures, AdminWalletRow>[]>(() => [
  {
    id: "name",
    header: t("admin.wallets.columns.name"),
    cell: ({ row }) => {
      const wallet = row.original;
      return h("div", { class: "grid gap-0.5" }, [
        h("span", { class: "flex flex-wrap items-center gap-2" }, [
          h(NuxtLink, { to: detailPath(wallet), class: "font-medium hover:underline", onClick: (event: Event) => event.stopPropagation() }, () => nameOf(wallet)),
          wallet.disabled ? h(Badge, { variant: "secondary" }, () => t("admin.wallets.disabled")) : null,
        ]),
        wallet.lastActivityAt === null ? h("span", { class: "text-muted-foreground text-xs" }, t("admin.wallets.noActivity")) : null,
      ]);
    },
  },
  { id: "phone", header: t("admin.wallets.columns.phone"), cell: ({ row }) => h("span", { dir: "ltr", class: "whitespace-nowrap" }, formatPhoneForDisplay(row.original.phoneE164, digits.value)) },
  { id: "balance", header: t("admin.wallets.columns.balance"), cell: ({ row }) => numberCell(row.original.postedBalanceToman) },
  { id: "held", header: t("admin.wallets.columns.held"), cell: ({ row }) => numberCell(row.original.heldToman) },
  { id: "spendable", header: t("admin.wallets.columns.spendable"), cell: ({ row }) => numberCell(row.original.availableToman) },
  {
    id: "pending",
    header: t("admin.wallets.columns.pending"),
    cell: ({ row }) => (row.original.pendingCount > 0 ? h(Badge, { variant: "outline" }, () => t("admin.wallets.pendingBadge", { count: toLocaleDigits(String(row.original.pendingCount), digits.value) })) : null),
  },
  {
    id: "activity",
    header: t("admin.wallets.columns.lastActivity"),
    cell: ({ row }) => h("span", { class: "whitespace-nowrap" }, row.original.lastActivityAt ? formatDateTime(row.original.lastActivityAt, digits.value) : "—"),
  },
]);
</script>

<template>
  <div class="flex flex-col gap-4">
    <AdminPageHeader :title="t('admin.nav.items.wallets')" :icon="ADMIN_NAV_ICONS.wallets" />

    <!-- Shop-wide totals: independent of the search and filter; they stack on phones. -->
    <div class="grid gap-3 sm:grid-cols-2" data-slot="wallet-totals">
      <Card>
        <CardContent class="grid gap-1">
          <p class="text-muted-foreground text-sm">{{ t("admin.wallets.totals.balance") }}</p>
          <Skeleton v-if="!list.data.value" class="h-8 w-40" />
          <p v-else class="text-2xl font-semibold tabular-nums" data-slot="total-balance">{{ money(list.data.value.totals.postedToman) }}</p>
        </CardContent>
      </Card>
      <Card>
        <CardContent class="grid gap-1">
          <p class="text-muted-foreground text-sm">{{ t("admin.wallets.totals.held") }}</p>
          <Skeleton v-if="!list.data.value" class="h-8 w-40" />
          <p v-else class="text-2xl font-semibold tabular-nums" data-slot="total-held">{{ money(list.data.value.totals.heldToman) }}</p>
        </CardContent>
      </Card>
    </div>

    <div class="flex w-full flex-wrap items-center gap-2" role="search">
      <AdminSearchInput v-model="searchText" class="max-w-xs min-w-48 flex-1" :aria-label="t('admin.wallets.searchLabel')" :placeholder="t('admin.wallets.searchPlaceholder')" />
      <Select :model-value="state.filter ?? ALL" @update:model-value="(value) => setState({ filter: value === ALL ? undefined : (String(value) as WalletListState['filter']) })">
        <SelectTrigger class="w-56" :aria-label="t('admin.wallets.filters.show')"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem :value="ALL">{{ t("admin.wallets.filters.all") }}</SelectItem>
          <SelectItem v-for="filter in WALLET_LIST_FILTERS" :key="filter" :value="filter">{{ t(`admin.wallets.filters.${filter}`) }}</SelectItem>
        </SelectContent>
      </Select>
      <Button v-if="hasFilters" type="button" variant="ghost" @click="clearFilters">{{ t("admin.wallets.clearFilters") }}</Button>
    </div>

    <div v-if="list.isError.value && !list.data.value" role="alert" class="flex flex-col items-start gap-3 rounded-lg border p-4">
      <p class="text-sm font-medium">{{ t("admin.wallets.loadError") }}</p>
      <Button type="button" variant="outline" size="sm" @click="list.refetch()">{{ t("admin.shell.retry") }}</Button>
    </div>
    <div v-else-if="list.isPending.value" class="grid gap-2" data-slot="list-loading" aria-busy="true">
      <Skeleton v-for="n in 5" :key="n" class="h-14 w-full" />
    </div>
    <div v-else class="overflow-x-auto" :class="list.isPlaceholderData.value ? 'opacity-60' : undefined">
      <DataTable
        :columns="columns"
        :data="list.data.value?.items ?? []"
        :row-count="total"
        :page-size="ADMIN_PAGE_SIZE"
        :page="state.page"
        clickable-rows
        @row-click="openWallet"
        @update:page="(next: number) => replaceState({ ...state, page: next })"
      >
        <template #empty>
          <DataTableEmpty v-if="hasFilters" :title="t('admin.wallets.noResults.title')" :description="t('admin.wallets.noResults.description')">
            <Button type="button" variant="outline" @click="clearFilters">{{ t("admin.wallets.clearFilters") }}</Button>
          </DataTableEmpty>
          <DataTableEmpty v-else :title="t('admin.wallets.empty.title')" :description="t('admin.wallets.empty.description')" />
        </template>
      </DataTable>
    </div>
  </div>
</template>
