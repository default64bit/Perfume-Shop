<script setup lang="ts">
import { IconPlus } from "@tabler/icons-vue";
import { h } from "vue";
import type { ColumnDef } from "@tanstack/vue-table";
import { toast } from "vue-sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable, type DataTableFeatures } from "@/components/ui/data-table";
import { Skeleton } from "@/components/ui/skeleton";
import { ADMIN_NAV_ICONS } from "~/components/admin/admin-nav-icons";
import AdminEmptyState from "~/components/admin/AdminEmptyState.vue";
import AdminCardList from "~/components/admin/AdminCardList.vue";
import AdminRowCard from "~/components/admin/AdminRowCard.vue";
import AdminViewSwitch from "~/components/admin/AdminViewSwitch.vue";
import type { AdminCardFact, AdminListView } from "~/components/admin/admin-list-view";
import BottleSizeFormDialog from "~/components/admin/BottleSizeFormDialog.vue";
import BottleSizeRowActions from "~/components/admin/BottleSizeRowActions.vue";
import { useAdminBottleSizesList, useBottleSizeMutations } from "~/composables/admin/useAdminBottleSizes";
import { ADMIN_PAGE_SIZE } from "~~/shared/schemas/admin-list";
import type { AdminBottleSizeRow } from "~~/shared/schemas/admin-bottle-sizes";
import { parseApiError, parseMissingCount } from "~~/shared/utils/api-error-client";
import { formatDate } from "~~/shared/utils/format-date";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";

// Bottle sizes list (admin-bottle-sizes spec): server-driven table, `page` in the URL, one create
// dialog. Sizes are never searched (the list is short).
definePageMeta({ permission: "manage-bottle-sizes" });

const { t, locale } = useI18n();
const route = useRoute();
const router = useRouter();
useHead({ title: () => t("admin.nav.items.bottleSizes") });

const { session } = useAuthSession();
const permissions = computed(() => (session.value?.loggedIn ? (session.value.user?.permissions ?? []) : []));
const canSetPrices = computed(() => permissions.value.includes("manage-product-prices"));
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

/** The coverage line, and for a disabled size the muted drafts/archived line beneath it. */
const coverageOf = (size: AdminBottleSizeRow): { value: string; hint?: string } => {
  if (size.enabled) return { value: t("admin.bottleSizes.coverage.enabled", { count: digits(size.pricedCount) }, size.pricedCount) };
  const { publishedTotal, publishedPriced, draftMissing, archivedMissing } = size.coverage;
  const others = draftMissing + archivedMissing;
  return {
    value: publishedTotal === 0 ? t("admin.bottleSizes.coverage.noPublished") : t("admin.bottleSizes.coverage.disabled", { priced: digits(publishedPriced), total: digits(publishedTotal) }),
    hint: others > 0 ? t("admin.bottleSizes.coverage.otherMissing", { count: digits(others) }, others) : undefined,
  };
};
const coverageCell = (size: AdminBottleSizeRow) => {
  const { value, hint } = coverageOf(size);
  return h("div", { class: "grid" }, [h("span", null, value), hint ? h("span", { class: "text-muted-foreground text-xs" }, hint) : null]);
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
  {
    id: "actions",
    header: t("admin.bottleSizes.columns.actions"),
    cell: ({ row }) => h(BottleSizeRowActions, { size: row.original, canSetPrices: canSetPrices.value, onEnable: () => enableSize(row.original), onDisable: () => askDisable(row.original), onDelete: () => askDelete(row.original) }),
  },
]);

const formOpen = ref(false);

// The card view (admin-shell spec "Table and card views"): the same rows as one-line cards. Not saved; tables first.
const view = ref<AdminListView>("table");
const sizeFacts = (size: AdminBottleSizeRow): AdminCardFact[] => [
  { label: t("admin.bottleSizes.columns.coverage"), ...coverageOf(size) },
  { label: t("admin.bottleSizes.columns.updated"), value: formatDate(size.updatedAt, digitLocale.value) },
];

const { enable, disable, remove } = useBottleSizeMutations();
const sizeName = (size: AdminBottleSizeRow) => t("admin.bottleSizes.sizeLabel", { ml: digits(size.sizeMl) });
// The server decides: a refusal (published perfumes still unpriced, or the size changed under us) is explained, and the list refreshes.
async function enableSize(size: AdminBottleSizeRow) {
  try {
    await enable.mutateAsync(size.id);
    toast.success(t("admin.bottleSizes.toast.enabled", { size: sizeName(size) }));
  } catch (error) {
    const parsed = parseApiError(error);
    const missing = parseMissingCount(error);
    if (parsed.code === "prices_incomplete") toast.error(t("admin.bottleSizes.actions.enableBlocked", { count: digits(missing ?? 0) }, missing ?? 0));
    else if (parsed.code === "invalid_transition") toast.error(t("admin.bottleSizes.toast.changed"));
    else if (parsed.status !== 401 && parsed.status !== 403) toast.error(t("admin.bottleSizes.toast.enableFailed"));
  }
}

// `disabling` outlives the dialog's closing: the confirm button closes the dialog before its click handler runs.
const disabling = ref<AdminBottleSizeRow | null>(null);
const disableOpen = ref(false);
const askDisable = (size: AdminBottleSizeRow) => {
  disabling.value = size;
  disableOpen.value = true;
};
// Delete (only a disabled, never-used size): same shape as the disable confirmation.
const deleting = ref<AdminBottleSizeRow | null>(null);
const deleteOpen = ref(false);
const askDelete = (size: AdminBottleSizeRow) => {
  deleting.value = size;
  deleteOpen.value = true;
};
async function confirmDelete() {
  const size = deleting.value;
  if (!size) return;
  try {
    await remove.mutateAsync(size.id);
    toast.success(t("admin.bottleSizes.toast.deleted", { size: sizeName(size) }));
  } catch (error) {
    const parsed = parseApiError(error);
    if (parsed.code === "in_use") toast.error(t("admin.bottleSizes.toast.inUse"));
    else if (parsed.code === "invalid_transition") toast.error(t("admin.bottleSizes.toast.changed"));
    else if (parsed.status !== 401 && parsed.status !== 403) toast.error(t("admin.bottleSizes.toast.deleteFailed"));
  } finally {
    deleting.value = null;
  }
}

const isLastEnabled = computed(() => (list.data.value?.enabledCount ?? 0) <= 1);
async function confirmDisable() {
  const size = disabling.value;
  if (!size) return;
  try {
    await disable.mutateAsync(size.id);
    toast.success(t("admin.bottleSizes.toast.disabled", { size: sizeName(size) }));
  } catch (error) {
    const parsed = parseApiError(error);
    if (parsed.code === "invalid_transition") toast.error(t("admin.bottleSizes.toast.changed"));
    else if (parsed.status !== 401 && parsed.status !== 403) toast.error(t("admin.bottleSizes.toast.disableFailed"));
  } finally {
    disabling.value = null;
  }
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <AdminPageHeader :title="t('admin.nav.items.bottleSizes')" :icon="ADMIN_NAV_ICONS['bottle-sizes']">
      <template v-if="!isEmpty" #actions>
        <Button type="button" @click="formOpen = true"><IconPlus aria-hidden="true" />{{ t("admin.bottleSizes.newButton") }}</Button>
      </template>
      <template v-if="!isEmpty" #toolbar>
        <AdminViewSwitch v-model="view" />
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
      <AdminCardList
        v-if="view === 'cards'"
        layout="rows"
        :label="t('admin.nav.items.bottleSizes')"
        :items="list.data.value?.items ?? []"
        :total="total"
        :page-size="ADMIN_PAGE_SIZE"
        :page="page"
        @update:page="(next: number) => setPage(next)"
      >
        <template #default="{ item }">
          <AdminRowCard :title="sizeName(item)" :facts="sizeFacts(item)">
            <template #media>
              <component :is="ADMIN_NAV_ICONS['bottle-sizes']" class="text-muted-foreground size-5" aria-hidden="true" />
            </template>
            <template #badges>
              <Badge :variant="item.enabled ? 'default' : 'secondary'">{{ t(`admin.bottleSizes.status.${item.enabled ? "enabled" : "disabled"}`) }}</Badge>
            </template>
            <template #actions>
              <BottleSizeRowActions :size="item" :can-set-prices="canSetPrices" @enable="enableSize(item)" @disable="askDisable(item)" @delete="askDelete(item)" />
            </template>
          </AdminRowCard>
        </template>
      </AdminCardList>
      <DataTable
        v-else
        :columns="columns"
        :data="list.data.value?.items ?? []"
        :row-count="total"
        :page-size="ADMIN_PAGE_SIZE"
        :page="page"
        @update:page="(next: number) => setPage(next)"
      />
    </div>

    <BottleSizeFormDialog v-model:open="formOpen" />

    <AlertDialog v-model:open="disableOpen">
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{{ t("admin.bottleSizes.disableDialog.title", { size: disabling ? sizeName(disabling) : "" }) }}</AlertDialogTitle>
          <AlertDialogDescription as="div" class="grid gap-2">
            <p>{{ t("admin.bottleSizes.disableDialog.effects") }}</p>
            <p v-if="isLastEnabled" class="text-destructive font-medium" data-slot="last-enabled-warning">{{ t("admin.bottleSizes.disableDialog.lastEnabled") }}</p>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{{ t("admin.bottleSizes.disableDialog.cancel") }}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" @click="confirmDisable">{{ t("admin.bottleSizes.disableDialog.confirm") }}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>

    <AlertDialog v-model:open="deleteOpen">
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{{ t("admin.bottleSizes.deleteDialog.title", { size: deleting ? sizeName(deleting) : "" }) }}</AlertDialogTitle>
          <AlertDialogDescription>{{ t("admin.bottleSizes.deleteDialog.description", { size: deleting ? sizeName(deleting) : "" }) }}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{{ t("admin.bottleSizes.deleteDialog.cancel") }}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" @click="confirmDelete">{{ t("admin.bottleSizes.deleteDialog.confirm") }}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>
