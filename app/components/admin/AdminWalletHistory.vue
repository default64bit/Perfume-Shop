<script setup lang="ts">
import { h } from "vue";
import type { ColumnDef } from "@tanstack/vue-table";
import { Button } from "@/components/ui/button";
import { DataTable, DataTableEmpty, type DataTableFeatures } from "@/components/ui/data-table";
import { Skeleton } from "@/components/ui/skeleton";
import type { useAdminWalletTransactions } from "~/composables/admin/useAdminWallets";
import { ADMIN_PAGE_SIZE } from "~~/shared/schemas/admin-list";
import type { AdminWalletTransaction } from "~~/shared/schemas/admin-wallets";
import { formatDateTime } from "~~/shared/utils/format-date";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { formatToman } from "~~/shared/utils/mega-menu";
import { signedAmount, walletTypeKey } from "~~/shared/utils/wallet";

// The posted ledger entries (holds are never rows), newest first, with the adjusting admin. Without
// `view-wallet-transactions` a muted note replaces the table and no request is made.
const props = defineProps<{ allowed: boolean; history: ReturnType<typeof useAdminWalletTransactions> }>();
const page = defineModel<number>("page", { required: true });
const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const list = computed(() => props.history.data.value);
// A page past the end moves to the last page (the server answers 200 with no rows).
watch(list, (data) => {
  if (data && data.items.length === 0 && data.total > 0 && page.value > 1) page.value = Math.ceil(data.total / ADMIN_PAGE_SIZE);
});

const reference = (entry: AdminWalletTransaction) => {
  if (entry.orderNumber !== null) return t("profile.wallet.transactions.order", { number: toLocaleDigits(String(entry.orderNumber), digits.value) });
  if (entry.type === "adjustment") {
    const by = entry.actor ? t("admin.wallets.detail.history.by", { name: entry.actor.name ?? t("admin.wallets.noName") }) : "";
    return [entry.reason, by].filter(Boolean).join(" · ");
  }
  return "—";
};

const columns = computed<ColumnDef<DataTableFeatures, AdminWalletTransaction>[]>(() => [
  { id: "date", header: t("admin.wallets.detail.history.columns.date"), cell: ({ row }) => h("time", { datetime: row.original.createdAt, class: "whitespace-nowrap" }, formatDateTime(row.original.createdAt, digits.value)) },
  { id: "type", header: t("admin.wallets.detail.history.columns.type"), cell: ({ row }) => t(`profile.wallet.types.${walletTypeKey(row.original.type)}`) },
  {
    id: "amount",
    header: t("admin.wallets.detail.history.columns.amount"),
    cell: ({ row }) => {
      const amount = signedAmount(row.original.amountToman, digits.value);
      const decrease = amount.direction === "decrease";
      return h("div", { class: ["grid gap-0.5", decrease ? "text-destructive" : "text-emerald-600 dark:text-emerald-400"], "data-direction": amount.direction }, [
        h("span", { class: "tabular-nums whitespace-nowrap font-medium" }, [h("bdi", { dir: "ltr" }, `${amount.sign}${amount.digits}`), ` ${t("profile.wallet.unit")}`]),
        h("span", { class: "text-xs" }, t(`profile.wallet.transactions.${amount.direction}`)),
      ]);
    },
  },
  { id: "balanceAfter", header: t("admin.wallets.detail.history.columns.balanceAfter"), cell: ({ row }) => h("span", { class: "tabular-nums whitespace-nowrap" }, t("admin.wallets.amount", { amount: formatToman(row.original.balanceAfterToman, digits.value) })) },
  { id: "reference", header: t("admin.wallets.detail.history.columns.reference"), cell: ({ row }) => h("p", { class: "max-w-72 min-w-40 break-words whitespace-normal" }, reference(row.original)) },
]);
</script>

<template>
  <section class="flex flex-col gap-2" data-slot="wallet-history">
    <h2 id="wallet-history-title" class="text-base font-semibold">{{ t("admin.wallets.detail.history.title") }}</h2>
    <p v-if="!allowed" role="note" class="text-muted-foreground rounded-lg border p-4 text-sm" data-slot="history-permission-note">{{ t("admin.wallets.detail.history.noPermission") }}</p>
    <div v-else-if="history.isError.value && !list" role="alert" class="flex flex-col items-start gap-3 rounded-lg border p-4">
      <p class="text-sm font-medium">{{ t("admin.wallets.detail.history.loadError") }}</p>
      <Button type="button" variant="outline" size="sm" @click="history.refetch()">{{ t("admin.shell.retry") }}</Button>
    </div>
    <div v-else-if="history.isPending.value" class="grid gap-2" data-slot="history-loading" aria-busy="true">
      <Skeleton v-for="n in 4" :key="n" class="h-12 w-full" />
    </div>
    <div v-else class="overflow-x-auto" :class="history.isPlaceholderData.value ? 'opacity-60' : undefined">
      <DataTable :columns="columns" :data="list?.items ?? []" :row-count="list?.total ?? 0" :page-size="ADMIN_PAGE_SIZE" :scroll-label="t('admin.wallets.detail.history.title')" v-model:page="page">
        <template #empty>
          <DataTableEmpty :title="t('admin.wallets.detail.history.empty')" description="" />
        </template>
      </DataTable>
    </div>
  </section>
</template>
