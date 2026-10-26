<script setup lang="ts">
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { AdminWalletHold } from "~~/shared/schemas/admin-wallets";
import { formatDateTime } from "~~/shared/utils/format-date";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { formatToman } from "~~/shared/utils/mega-menu";

// Funds an open order is holding: amount, the order number (plain text until the Orders page exists)
// and when the hold was placed. Holds are not ledger entries.
defineProps<{ holds: AdminWalletHold[] }>();
const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
</script>

<template>
  <section class="flex flex-col gap-2" data-slot="wallet-holds">
    <h2 id="wallet-holds-title" class="text-base font-semibold">{{ t("admin.wallets.detail.holds.title") }}</h2>
    <p v-if="holds.length === 0" class="text-muted-foreground rounded-lg border p-4 text-sm">{{ t("admin.wallets.detail.holds.empty") }}</p>
    <div v-else class="overflow-x-auto rounded-md border">
      <Table :scroll-label="t('admin.wallets.detail.holds.title')">
        <TableHeader class="bg-muted/40">
          <TableRow>
            <TableHead>{{ t("admin.wallets.detail.holds.order") }}</TableHead>
            <TableHead>{{ t("admin.wallets.detail.holds.amount") }}</TableHead>
            <TableHead>{{ t("admin.wallets.detail.holds.placed") }}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow v-for="hold in holds" :key="hold.orderId">
            <TableCell>{{ t("profile.wallet.transactions.order", { number: toLocaleDigits(String(hold.orderNumber), digits) }) }}</TableCell>
            <TableCell class="tabular-nums whitespace-nowrap">{{ t("admin.wallets.amount", { amount: formatToman(hold.amountToman, digits) }) }}</TableCell>
            <TableCell class="whitespace-nowrap">{{ formatDateTime(hold.createdAt, digits) }}</TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </div>
  </section>
</template>
