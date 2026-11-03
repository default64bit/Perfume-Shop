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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DataTable,
  DataTableEmpty,
  type DataTableFeatures,
} from "@/components/ui/data-table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { ADMIN_NAV_ICONS } from "~/components/admin/admin-nav-icons";
import AdminEmptyState from "~/components/admin/AdminEmptyState.vue";
import AdminSearchInput from "~/components/admin/AdminSearchInput.vue";
import AdminCardList from "~/components/admin/AdminCardList.vue";
import AdminRowCard from "~/components/admin/AdminRowCard.vue";
import AdminViewSwitch from "~/components/admin/AdminViewSwitch.vue";
import type { AdminCardFact, AdminListView } from "~/components/admin/admin-list-view";
import AdminAnalyticsStrip from "~/components/admin/AdminAnalyticsStrip.vue";
import DiscountFormDialog from "~/components/admin/DiscountFormDialog.vue";
import DiscountRowActions from "~/components/admin/DiscountRowActions.vue";
import AdminPromotionsPanel from "~/components/admin/AdminPromotionsPanel.vue";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  useAdminDiscountsList,
  useDiscountMutations,
} from "~/composables/admin/useAdminDiscounts";
import { useAdminPromotionsList } from "~/composables/admin/useAdminPromotions";
import { ADMIN_PAGE_SIZE } from "~~/shared/schemas/admin-list";
import type { AdminDiscountRow } from "~~/shared/schemas/admin-discounts";
import { parseApiError } from "~~/shared/utils/api-error-client";
import {
  buildDiscountListUrlQuery,
  parseDiscountListUrl,
  type DiscountListState,
} from "~~/shared/utils/discount-list-url";
import {
  DISCOUNT_STATUSES,
  type DiscountStatus,
} from "~~/shared/utils/discount-status";
import { formatDateTime } from "~~/shared/utils/format-date";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { formatToman } from "~~/shared/utils/mega-menu";
import {
  buildPromotionListUrlQuery,
  parsePromotionListUrl,
  type PromotionListState,
} from "~~/shared/utils/promotion-list-url";
import {
  PROMOTION_STATUSES,
  type PromotionStatus,
} from "~~/shared/utils/promotion-status";

// The admin Discounts list (admin-discounts spec): a server-driven table with search and a status
// filter in the URL, Previous/Next pages, one dialog for create and edit, and confirms for Disable and Delete.
definePageMeta({ permission: "manage-discounts" });

const { t, locale } = useI18n();
const route = useRoute();
const router = useRouter();
useHead({ title: () => t("admin.nav.items.discounts") });

const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const num = (value: number) => toLocaleDigits(String(value), digits.value);
const camel = (value: string) =>
  value.replace(/_(\w)/g, (_, char: string) => char.toUpperCase());

// The URL is the single source of the list state; every change replaces the history entry.
const state = computed(() => parseDiscountListUrl(route.query));
const hasFilters = computed(() => Boolean(state.value.q || state.value.status));
const setState = (next: Partial<DiscountListState>) =>
  router.replace({
    query: buildDiscountListUrlQuery({ ...state.value, page: 1, ...next }),
  });
const clearFilters = () => router.replace({ query: {} });
const tab = computed(() => (route.query.tab === "promotions" ? "promotions" : "codes"));
const setTab = (value: string | number) => {
  if (value === "promotions") void router.replace({ query: { tab: "promotions" } });
  else void router.replace({ query: buildDiscountListUrlQuery(state.value) });
};

const promoState = computed(() => parsePromotionListUrl(route.query));
const promoHasFilters = computed(() => Boolean(promoState.value.q || promoState.value.status));
const setPromoState = (next: Partial<PromotionListState>) =>
  router.replace({ query: buildPromotionListUrlQuery({ ...promoState.value, page: 1, ...next }) });
const clearPromoFilters = () => router.replace({ query: { tab: "promotions" } });
const promotionDialog = ref(false);

const searchText = ref(state.value.q ?? "");
watch(
  () => state.value.q,
  (value) => (searchText.value = value ?? ""),
);
const applySearch = useDebounceFn(
  (value: string) => setState({ q: value.trim() || undefined }),
  300,
);
watch(searchText, (value) => {
  if (tab.value !== "codes") return;
  if (value.trim() !== (state.value.q ?? "")) applySearch(value);
});

const promoSearchText = ref(promoState.value.q ?? "");
watch(
  () => promoState.value.q,
  (value) => (promoSearchText.value = value ?? ""),
);
const applyPromoSearch = useDebounceFn(
  (value: string) => setPromoState({ q: value.trim() || undefined }),
  300,
);
watch(promoSearchText, (value) => {
  if (tab.value !== "promotions") return;
  if (value.trim() !== (promoState.value.q ?? "")) applyPromoSearch(value);
});

const list = useAdminDiscountsList(state);
const promoList = useAdminPromotionsList(promoState, computed(() => tab.value === "promotions"));
const total = computed(() => list.data.value?.total ?? 0);
const isEmpty = computed(
  () => Boolean(list.data.value) && total.value === 0 && !hasFilters.value,
);
const promoIsEmpty = computed(
  () => Boolean(promoList.data.value) && (promoList.data.value?.total ?? 0) === 0 && !promoHasFilters.value,
);
// A page past the end moves to the last page (the server answers 200 with no rows).
watch(
  () => list.data.value,
  (data) => {
    if (
      data &&
      data.items.length === 0 &&
      data.total > 0 &&
      state.value.page > 1
    )
      router.replace({
        query: buildDiscountListUrlQuery({
          ...state.value,
          page: Math.ceil(data.total / ADMIN_PAGE_SIZE),
        }),
      });
  },
);

const ALL = "all";
const statusVariant = {
  active: "default",
  scheduled: "secondary",
  ended: "outline",
  disabled: "outline",
  used_up: "destructive",
} as const;

// --- the dialog and the confirms ---------------------------------------------------------------
const dialogOpen = ref(false);
const editing = ref<AdminDiscountRow | null>(null);
const openCreate = () => {
  editing.value = null;
  dialogOpen.value = true;
};
const openEdit = (discount: AdminDiscountRow) => {
  editing.value = discount;
  dialogOpen.value = true;
};

const { setEnabled, remove } = useDiscountMutations();
type Confirm = { kind: "disable" | "delete"; discount: AdminDiscountRow };
const confirming = ref<Confirm | null>(null);
const confirmOpen = ref(false);
const ask = (kind: Confirm["kind"], discount: AdminDiscountRow) => {
  confirming.value = { kind, discount };
  confirmOpen.value = true;
};

/** A conflict (another admin got there first) refetches the list and says so; other failures say they failed. */
function failed(error: unknown, fallbackKey: string) {
  const parsed = parseApiError(error);
  if (parsed.code === "stale_version")
    toast.error(t("admin.discounts.toast.stale"));
  else if (parsed.code === "invalid_transition")
    toast.error(t("admin.discounts.toast.invalidTransition"));
  else if (parsed.code === "in_use")
    toast.error(t("admin.discounts.toast.inUse"));
  else if (parsed.status !== 401 && parsed.status !== 403)
    toast.error(t(fallbackKey));
  if (parsed.status === 409 || parsed.status === 404) void list.refetch();
}
async function enable(discount: AdminDiscountRow) {
  try {
    await setEnabled.mutateAsync({
      id: discount.id,
      enabled: true,
      expectedUpdatedAt: discount.updatedAt,
    });
    toast.success(t("admin.discounts.toast.enabled"));
  } catch (error) {
    failed(error, "admin.discounts.toast.stateFailed");
  }
}
// `confirming` outlives the dialog's closing: the confirm button closes the dialog before its click handler runs.
async function confirmAction() {
  const current = confirming.value;
  if (!current) return;
  try {
    if (current.kind === "disable") {
      await setEnabled.mutateAsync({
        id: current.discount.id,
        enabled: false,
        expectedUpdatedAt: current.discount.updatedAt,
      });
      toast.success(t("admin.discounts.toast.disabled"));
    } else {
      await remove.mutateAsync({
        id: current.discount.id,
        expectedUpdatedAt: current.discount.updatedAt,
      });
      toast.success(t("admin.discounts.toast.deleted"));
    }
  } catch (error) {
    failed(
      error,
      current.kind === "disable"
        ? "admin.discounts.toast.stateFailed"
        : "admin.discounts.toast.deleteFailed",
    );
  } finally {
    confirming.value = null;
  }
}

// --- the card view (admin-shell spec "Table and card views") -----------------------------------
// One choice for both tabs; not saved, so the page opens on the tables. Codes are one-line cards with the
// percentage in the media tile; the Promotions panel draws its own tiles.
const view = ref<AdminListView>("table");
const usageOf = (item: AdminDiscountRow) => {
  const used = item.usage.paid + item.usage.pending;
  return item.maxRedemptions === null ? num(used) : `${num(used)} / ${num(item.maxRedemptions)}`;
};
const codeFacts = (item: AdminDiscountRow): AdminCardFact[] => [
  {
    label: t("admin.discounts.columns.window"),
    value: t("admin.discounts.windowFrom", { time: formatDateTime(item.startsAt, digits.value) }),
    hint: t("admin.discounts.windowTo", { time: formatDateTime(item.endsAt, digits.value) }),
  },
  {
    label: t("admin.discounts.columns.usage"),
    value: usageOf(item),
    hint: item.usage.pending > 0 ? t("admin.discounts.pendingCount", { count: num(item.usage.pending) }) : undefined,
  },
  { label: t("admin.discounts.columns.minimum"), value: item.minSubtotalToman ? money(item.minSubtotalToman) : "—" },
];

// --- the table ---------------------------------------------------------------------------------
const money = (amount: number) =>
  t("admin.discounts.amount", { amount: formatToman(amount, digits.value) });
const columns = computed<ColumnDef<DataTableFeatures, AdminDiscountRow>[]>(
  () => [
    {
      id: "code",
      header: t("admin.discounts.columns.code"),
      cell: ({ row }) =>
        h(
          "span",
          { class: "font-mono font-medium", dir: "ltr" },
          row.original.code,
        ),
    },
    {
      id: "percentage",
      header: t("admin.discounts.columns.percentage"),
      cell: ({ row }) =>
        h(
          "span",
          { class: "tabular-nums text-base font-semibold" },
          t("admin.discounts.percent", { value: num(row.original.percentage) }),
        ),
    },
    {
      id: "window",
      header: t("admin.discounts.columns.window"),
      cell: ({ row }) =>
        h("div", { class: "grid gap-0.5 text-sm whitespace-nowrap" }, [
          h(
            "span",
            t("admin.discounts.windowFrom", {
              time: formatDateTime(row.original.startsAt, digits.value),
            }),
          ),
          h(
            "span",
            { class: "text-muted-foreground" },
            t("admin.discounts.windowTo", {
              time: formatDateTime(row.original.endsAt, digits.value),
            }),
          ),
        ]),
    },
    {
      id: "minimum",
      header: t("admin.discounts.columns.minimum"),
      cell: ({ row }) =>
        row.original.minSubtotalToman
          ? h(
              "span",
              { class: "tabular-nums whitespace-nowrap" },
              money(row.original.minSubtotalToman),
            )
          : "—",
    },
    {
      id: "usage",
      header: t("admin.discounts.columns.usage"),
      cell: ({ row }) => {
        const item = row.original;
        return h("div", { class: "grid gap-0.5" }, [
          h("span", { class: "tabular-nums" }, usageOf(item)),
          item.usage.pending > 0
            ? h(
                "span",
                { class: "text-muted-foreground text-xs" },
                t("admin.discounts.pendingCount", {
                  count: num(item.usage.pending),
                }),
              )
            : null,
        ]);
      },
    },
    {
      id: "status",
      header: t("admin.discounts.columns.status"),
      cell: ({ row }) =>
        h(Badge, { variant: statusVariant[row.original.status] }, () =>
          t(`admin.discounts.status.${camel(row.original.status)}`),
        ),
    },
    {
      id: "actions",
      header: () =>
        h("span", { class: "sr-only" }, t("admin.discounts.columns.actions")),
      cell: ({ row }) =>
        h(DiscountRowActions, {
          discount: row.original,
          onEdit: () => openEdit(row.original),
          onEnable: () => enable(row.original),
          onDisable: () => ask("disable", row.original),
          onDelete: () => ask("delete", row.original),
        }),
    },
  ],
);
</script>

<template>
  <Tabs :model-value="tab" class="flex flex-col gap-4" @update:model-value="setTab">
    <AdminPageHeader
      :title="t('admin.nav.items.discounts')"
      :icon="ADMIN_NAV_ICONS.discounts"
    >
      <template v-if="(tab === 'codes' && !isEmpty) || (tab === 'promotions' && !promoIsEmpty)" #actions>
        <Button v-if="tab === 'codes'" type="button" data-slot="new-discount" @click="openCreate"
          ><IconPlus aria-hidden="true" />{{ t("admin.discounts.newButton") }}</Button
        >
        <Button v-else type="button" data-slot="new-promotion" @click="promotionDialog = true"
          ><IconPlus aria-hidden="true" />{{ t("admin.promotions.newButton") }}</Button
        >
      </template>
    </AdminPageHeader>
    <AdminAnalyticsStrip v-if="(tab === 'codes' && !isEmpty) || (tab === 'promotions' && !promoIsEmpty)" strip-key="discounts" />

    <div class="overflow-x-auto">
      <TabsList>
        <TabsTrigger value="codes">{{ t("admin.discounts.tab") }}</TabsTrigger>
        <TabsTrigger value="promotions" data-slot="promotions-tab">{{ t("admin.promotions.tab") }}</TabsTrigger>
      </TabsList>
    </div>

    <template v-if="(tab === 'codes' && !isEmpty) || (tab === 'promotions' && !promoIsEmpty)">
        <div v-if="tab === 'codes'" class="flex w-full flex-wrap items-center gap-2" role="search">
          <AdminSearchInput
            v-model="searchText"
            class="max-w-xs min-w-48 flex-1"
            :aria-label="t('admin.discounts.searchLabel')"
            :placeholder="t('admin.discounts.searchPlaceholder')"
          />
          <Select
            :model-value="state.status ?? ALL"
            @update:model-value="
              (value) =>
                setState({
                  status:
                    value === ALL
                      ? undefined
                      : (String(value) as DiscountStatus),
                })
            "
          >
            <SelectTrigger
              class="w-44"
              :aria-label="t('admin.discounts.filters.status')"
              ><SelectValue
            /></SelectTrigger>
            <SelectContent>
              <SelectItem :value="ALL">{{
                t("admin.discounts.filters.allStatuses")
              }}</SelectItem>
              <SelectItem
                v-for="status in DISCOUNT_STATUSES"
                :key="status"
                :value="status"
                >{{ t(`admin.discounts.status.${camel(status)}`) }}</SelectItem
              >
            </SelectContent>
          </Select>
          <Button
            v-if="hasFilters"
            type="button"
            variant="ghost"
            @click="clearFilters"
            >{{ t("admin.discounts.clearFilters") }}</Button
          >
          <AdminViewSwitch v-model="view" />
        </div>
        <div v-else class="flex w-full flex-wrap items-center gap-2" role="search">
          <AdminSearchInput
            v-model="promoSearchText"
            class="max-w-xs min-w-48 flex-1"
            :aria-label="t('admin.promotions.searchLabel')"
            :placeholder="t('admin.promotions.searchPlaceholder')"
          />
          <Select
            :model-value="promoState.status ?? ALL"
            @update:model-value="
              (value) =>
                setPromoState({
                  status:
                    value === ALL
                      ? undefined
                      : (String(value) as PromotionStatus),
                })
            "
          >
            <SelectTrigger
              class="w-44"
              :aria-label="t('admin.promotions.filters.status')"
              ><SelectValue
            /></SelectTrigger>
            <SelectContent>
              <SelectItem :value="ALL">{{ t("admin.promotions.filters.allStatuses") }}</SelectItem>
              <SelectItem v-for="status in PROMOTION_STATUSES" :key="status" :value="status">{{
                t(`admin.promotions.status.${status}`)
              }}</SelectItem>
            </SelectContent>
          </Select>
          <Button v-if="promoHasFilters" type="button" variant="ghost" @click="clearPromoFilters">{{
            t("admin.promotions.clearFilters")
          }}</Button>
          <AdminViewSwitch v-model="view" />
        </div>
    </template>

    <TabsContent value="codes" class="flex flex-col gap-4">

    <div
      v-if="list.isError.value && !list.data.value"
      role="alert"
      class="flex flex-col items-start gap-3 rounded-lg border p-4"
    >
      <p class="text-sm font-medium">{{ t("admin.discounts.loadError") }}</p>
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
      data-slot="list-loading"
      aria-busy="true"
    >
      <Skeleton v-for="n in 5" :key="n" class="h-14 w-full" />
    </div>
    <AdminEmptyState
      v-else-if="isEmpty"
      :icon="ADMIN_NAV_ICONS.discounts"
      :title="t('admin.discounts.empty.title')"
      :description="t('admin.discounts.empty.description')"
    >
      <template #actions>
        <Button type="button" data-slot="new-discount" @click="openCreate"
          ><IconPlus aria-hidden="true" />{{
            t("admin.discounts.newButton")
          }}</Button
        >
      </template>
    </AdminEmptyState>
    <div
      v-else
      class="overflow-x-auto"
      :class="list.isPlaceholderData.value ? 'opacity-60' : undefined"
    >
      <AdminCardList
        v-if="view === 'cards'"
        layout="rows"
        :label="t('admin.discounts.tab')"
        :items="list.data.value?.items ?? []"
        :total="total"
        :page-size="ADMIN_PAGE_SIZE"
        :page="state.page"
        @update:page="
          (next: number) =>
            router.replace({
              query: buildDiscountListUrlQuery({ ...state, page: next }),
            })
        "
      >
        <template #default="{ item }">
          <AdminRowCard :title="item.code" code :facts="codeFacts(item)">
            <template #media>
              <span class="text-sm font-semibold tabular-nums">{{ t("admin.discounts.percent", { value: num(item.percentage) }) }}</span>
            </template>
            <template #badges>
              <Badge :variant="statusVariant[item.status]">{{ t(`admin.discounts.status.${camel(item.status)}`) }}</Badge>
            </template>
            <template #actions>
              <DiscountRowActions
                :discount="item"
                @edit="openEdit(item)"
                @enable="enable(item)"
                @disable="ask('disable', item)"
                @delete="ask('delete', item)"
              />
            </template>
          </AdminRowCard>
        </template>
        <template #empty>
          <DataTableEmpty
            :title="t('admin.discounts.noResults.title')"
            :description="t('admin.discounts.noResults.description')"
          >
            <Button type="button" variant="outline" @click="clearFilters">{{
              t("admin.discounts.clearFilters")
            }}</Button>
          </DataTableEmpty>
        </template>
      </AdminCardList>
      <DataTable
        v-else
        :columns="columns"
        :data="list.data.value?.items ?? []"
        :row-count="total"
        :page-size="ADMIN_PAGE_SIZE"
        :page="state.page"
        @update:page="
          (next: number) =>
            router.replace({
              query: buildDiscountListUrlQuery({ ...state, page: next }),
            })
        "
      >
        <template #empty>
          <DataTableEmpty
            :title="t('admin.discounts.noResults.title')"
            :description="t('admin.discounts.noResults.description')"
          >
            <Button type="button" variant="outline" @click="clearFilters">{{
              t("admin.discounts.clearFilters")
            }}</Button>
          </DataTableEmpty>
        </template>
      </DataTable>
    </div>

    <DiscountFormDialog
      v-model:open="dialogOpen"
      :discount="editing"
      @stale="list.refetch()"
    />

    <AlertDialog v-model:open="confirmOpen">
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{{
            confirming?.kind === "delete"
              ? t("admin.discounts.confirmDelete.title", {
                  code: confirming.discount.code,
                })
              : t("admin.discounts.confirmDisable.title", {
                  code: confirming?.discount.code ?? "",
                })
          }}</AlertDialogTitle>
          <AlertDialogDescription>{{
            confirming?.kind === "delete"
              ? t("admin.discounts.confirmDelete.description")
              : t("admin.discounts.confirmDisable.description")
          }}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{{
            t("admin.discounts.dialog.cancel")
          }}</AlertDialogCancel>
          <AlertDialogAction
            :variant="confirming?.kind === 'delete' ? 'destructive' : 'default'"
            @click="confirmAction"
          >
            {{
              confirming?.kind === "delete"
                ? t("admin.discounts.confirmDelete.confirm")
                : t("admin.discounts.confirmDisable.confirm")
            }}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
      </AlertDialog>
      </TabsContent>
      <TabsContent value="promotions">
        <AdminPromotionsPanel v-if="tab === 'promotions'" v-model:create-open="promotionDialog" :view="view" />
      </TabsContent>
    </Tabs>
</template>
