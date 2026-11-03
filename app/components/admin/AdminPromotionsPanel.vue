<script setup lang="ts">
import { IconPlus } from "@tabler/icons-vue";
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
import { DataTable, DataTableEmpty, type DataTableFeatures } from "@/components/ui/data-table";
import { Skeleton } from "@/components/ui/skeleton";
import AdminCardList from "~/components/admin/AdminCardList.vue";
import AdminEmptyState from "~/components/admin/AdminEmptyState.vue";
import AdminTileCard from "~/components/admin/AdminTileCard.vue";
import type { AdminCardFact, AdminListView } from "~/components/admin/admin-list-view";
import PromotionFormDialog from "~/components/admin/PromotionFormDialog.vue";
import PromotionRowActions from "~/components/admin/PromotionRowActions.vue";
import { ADMIN_NAV_ICONS } from "~/components/admin/admin-nav-icons";
import { useAdminPromotionsList, usePromotionDetailLoader, usePromotionMutations } from "~/composables/admin/useAdminPromotions";
import { ADMIN_PAGE_SIZE } from "~~/shared/schemas/admin-list";
import type { AdminPromotionDetail, AdminPromotionListItem, AdminPromotionRow } from "~~/shared/schemas/admin-promotions";
import { parseApiError } from "~~/shared/utils/api-error-client";
import { formatDateTime } from "~~/shared/utils/format-date";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { buildPromotionListUrlQuery, parsePromotionListUrl } from "~~/shared/utils/promotion-list-url";

// The Promotions list. The page header owns New promotion, search, the status filter and the Table/Cards
// switch; in the card view each Promotion is a tile with its image behind the percentage.
const createOpen = defineModel<boolean>("createOpen", { default: false });
defineProps<{ view: AdminListView }>();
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

// --- edit, enable, disable and delete ----------------------------------------------------------
const editing = ref<AdminPromotionDetail | null>(null);
const editOpen = ref(false);
const loadDetail = usePromotionDetailLoader();
const { setEnabled, remove } = usePromotionMutations();
type Confirm = { kind: "disable" | "delete"; promotion: AdminPromotionRow };
const confirming = ref<Confirm | null>(null);
const confirmOpen = ref(false);
const ask = (kind: Confirm["kind"], promotion: AdminPromotionRow) => {
  confirming.value = { kind, promotion };
  confirmOpen.value = true;
};

/** A conflict (another admin got there first, or the Promotion is gone) refetches the list and says so. */
function failed(error: unknown, fallbackKey: string) {
  const parsed = parseApiError(error);
  if (parsed.code === "stale_version") toast.error(t("admin.promotions.toast.stale"));
  else if (parsed.code === "invalid_transition") toast.error(t("admin.promotions.toast.invalidTransition"));
  else if (parsed.code === "in_use") toast.error(t("admin.promotions.toast.inUse"));
  else if (parsed.status === 404) toast.error(t("admin.promotions.toast.notFound"));
  else if (parsed.status !== 401 && parsed.status !== 403) toast.error(t(fallbackKey));
  if (parsed.status === 409 || parsed.status === 404) void list.refetch();
}

// The dialog opens on a fresh copy, so the update timestamp it sends is the one the server holds now.
async function openEdit(promotion: AdminPromotionRow) {
  try {
    editing.value = await loadDetail(promotion.id);
    editOpen.value = true;
  } catch (error) {
    failed(error, "admin.promotions.toast.loadOneFailed");
  }
}
async function enable(promotion: AdminPromotionRow) {
  try {
    await setEnabled.mutateAsync({ id: promotion.id, enabled: true, expectedUpdatedAt: promotion.updatedAt });
    toast.success(t("admin.promotions.toast.enabled"));
  } catch (error) {
    failed(error, "admin.promotions.toast.stateFailed");
  }
}
// `confirming` outlives the dialog's closing: the confirm button closes the dialog before its click handler runs.
async function confirmAction() {
  const current = confirming.value;
  if (!current) return;
  try {
    if (current.kind === "disable") {
      await setEnabled.mutateAsync({ id: current.promotion.id, enabled: false, expectedUpdatedAt: current.promotion.updatedAt });
      toast.success(t("admin.promotions.toast.disabled"));
    } else {
      await remove.mutateAsync({ id: current.promotion.id });
      toast.success(t("admin.promotions.toast.deleted"));
    }
  } catch (error) {
    failed(error, current.kind === "disable" ? "admin.promotions.toast.stateFailed" : "admin.promotions.toast.deleteFailed");
  } finally {
    confirming.value = null;
  }
}

const targetOf = (target: AdminPromotionRow["target"]) => {
  if (target.kind === "all") return t("admin.promotions.target.all");
  if (target.kind === "gender" || target.kind === "temperature") return t(`admin.promotions.target.${target.kind}.${target.value}`);
  return t(`admin.promotions.target.${target.kind}`, target.count);
};
const promotionFacts = (row: AdminPromotionListItem): AdminCardFact[] => [
  { label: t("admin.promotions.columns.target"), value: targetOf(row.target) },
  {
    label: t("admin.promotions.columns.window"),
    value: t("admin.promotions.windowFrom", { time: formatDateTime(row.startsAt, digits.value) }),
    hint: t("admin.promotions.windowTo", { time: formatDateTime(row.endsAt, digits.value) }),
  },
];
const imageOf = (row: AdminPromotionListItem) => (row.image ? { url: row.image.url, alt: locale.value === "en" ? row.image.altEn : row.image.altFa } : null);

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
    cell: ({ row }) => targetOf(row.original.target),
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
  {
    id: "actions",
    header: () => h("span", { class: "sr-only" }, t("admin.promotions.columns.actions")),
    cell: ({ row }) =>
      h(PromotionRowActions, {
        promotion: row.original,
        onEdit: () => void openEdit(row.original),
        onEnable: () => void enable(row.original),
        onDisable: () => ask("disable", row.original),
        onDelete: () => ask("delete", row.original),
      }),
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
      <AdminCardList
        v-if="view === 'cards'"
        layout="tiles"
        :label="t('admin.promotions.tab')"
        :items="list.data.value?.items ?? []"
        :total="total"
        :page-size="ADMIN_PAGE_SIZE"
        :page="state.page"
        @update:page="setPage"
      >
        <template #default="{ item }">
          <AdminTileCard :title="titleOf(item)" :headline="t('admin.promotions.percent', { value: num(item.percentage) })" :image="imageOf(item)" :facts="promotionFacts(item)">
            <template #badges>
              <Badge :variant="statusVariant[item.status]">{{ t(`admin.promotions.status.${item.status}`) }}</Badge>
            </template>
            <template #actions>
              <PromotionRowActions
                :promotion="item"
                @edit="openEdit(item)"
                @enable="enable(item)"
                @disable="ask('disable', item)"
                @delete="ask('delete', item)"
              />
            </template>
          </AdminTileCard>
        </template>
        <template #empty>
          <DataTableEmpty :title="t('admin.promotions.noResults.title')" :description="t('admin.promotions.noResults.description')">
            <Button type="button" variant="outline" @click="clearFilters">{{ t("admin.promotions.clearFilters") }}</Button>
          </DataTableEmpty>
        </template>
      </AdminCardList>
      <DataTable v-else :columns="columns" :data="list.data.value?.items ?? []" :row-count="total" :page-size="ADMIN_PAGE_SIZE" :page="state.page" @update:page="setPage">
        <template #empty>
          <DataTableEmpty :title="t('admin.promotions.noResults.title')" :description="t('admin.promotions.noResults.description')">
            <Button type="button" variant="outline" @click="clearFilters">{{ t("admin.promotions.clearFilters") }}</Button>
          </DataTableEmpty>
        </template>
      </DataTable>
    </div>
    <PromotionFormDialog v-model:open="createOpen" />
    <PromotionFormDialog v-model:open="editOpen" :promotion="editing" @stale="list.refetch()" />

    <AlertDialog v-model:open="confirmOpen">
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{{
            confirming?.kind === "delete"
              ? t("admin.promotions.confirmDelete.title", { title: confirming ? titleOf(confirming.promotion) : "" })
              : t("admin.promotions.confirmDisable.title", { title: confirming ? titleOf(confirming.promotion) : "" })
          }}</AlertDialogTitle>
          <AlertDialogDescription>{{
            confirming?.kind === "delete" ? t("admin.promotions.confirmDelete.description") : t("admin.promotions.confirmDisable.description")
          }}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{{ t("admin.promotions.dialog.cancel") }}</AlertDialogCancel>
          <AlertDialogAction :variant="confirming?.kind === 'delete' ? 'destructive' : 'default'" @click="confirmAction">
            {{ confirming?.kind === "delete" ? t("admin.promotions.confirmDelete.confirm") : t("admin.promotions.confirmDisable.confirm") }}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>
