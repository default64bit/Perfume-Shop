<script setup lang="ts">
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { AdminWalletOpenCase, AdminWalletPendingTopup } from "~~/shared/schemas/admin-wallets";
import { formatDateTime } from "~~/shared/utils/format-date";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { localizedPath } from "~~/shared/utils/locale-path";
import { formatToman } from "~~/shared/utils/mega-menu";

// Read-only pending payments: top-ups still waiting inside their deadline, and every open
// reconciliation case on the user's payment intents (top-up or order, any reason). The link into
// Payment reconciliation is offered only to an admin who may open that page. No action here.
defineProps<{ topups: AdminWalletPendingTopup[]; cases: AdminWalletOpenCase[]; canOpenReconciliation: boolean }>();
const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const money = (amount: number) => t("admin.wallets.amount", { amount: formatToman(amount, digits.value) });
const reconciliationPath = (caseId: string) => localizedPath(`/admin/payment-reconciliation?case=${caseId}`, digits.value);
const MAX_REDIRECTS = 3;
// Message keys are lowerCamel: `late_success` reads `lateSuccess`.
const camel = (value: string) => value.replace(/_(\w)/g, (_, char: string) => char.toUpperCase());
</script>

<template>
  <section class="flex flex-col gap-3" data-slot="wallet-pending">
    <h2 id="wallet-pending-title" class="text-base font-semibold">{{ t("admin.wallets.detail.pending.title") }}</h2>

    <div v-if="topups.length" class="overflow-x-auto rounded-md border" data-slot="pending-topups">
      <Table :scroll-label="t('admin.wallets.detail.pending.waiting')">
        <TableHeader class="bg-muted/40">
          <TableRow>
            <TableHead>{{ t("admin.wallets.detail.pending.waiting") }}</TableHead>
            <TableHead>{{ t("admin.wallets.detail.pending.deadline") }}</TableHead>
            <TableHead>{{ t("admin.wallets.detail.pending.redirects") }}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow v-for="topup in topups" :key="topup.intentId">
            <TableCell class="tabular-nums whitespace-nowrap">{{ money(topup.amountToman) }}</TableCell>
            <TableCell class="whitespace-nowrap">{{ formatDateTime(topup.deadlineAt, digits) }}</TableCell>
            <TableCell>{{ t("admin.wallets.detail.pending.redirectsUsed", { used: toLocaleDigits(String(topup.redirectCount), digits), max: toLocaleDigits(String(MAX_REDIRECTS), digits) }) }}</TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </div>

    <div v-if="cases.length" class="overflow-x-auto rounded-md border" data-slot="open-cases">
      <Table :scroll-label="t('admin.wallets.detail.pending.case')">
        <TableHeader class="bg-muted/40">
          <TableRow>
            <TableHead>{{ t("admin.wallets.detail.pending.case") }}</TableHead>
            <TableHead>{{ t("admin.wallets.detail.pending.expected") }}</TableHead>
            <TableHead>{{ t("admin.wallets.detail.pending.opened") }}</TableHead>
            <TableHead v-if="canOpenReconciliation"><span class="sr-only">{{ t("admin.wallets.detail.pending.link") }}</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow v-for="item in cases" :key="item.id" data-slot="open-case">
            <TableCell>
              <div class="flex flex-wrap items-center gap-2">
                <span class="font-medium">{{ t(`admin.wallets.detail.pending.reasons.${camel(item.reason)}`) }}</span>
                <Badge variant="outline" :class="item.intentKind === 'wallet_topup' ? 'bg-emerald-600/10 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-400' : 'bg-destructive/10 text-destructive dark:bg-destructive/20'" :data-kind="item.intentKind">{{ t(`admin.wallets.detail.pending.kinds.${camel(item.intentKind)}`) }}</Badge>
                <span v-if="item.orderNumber !== null" class="text-muted-foreground text-xs">{{ t("profile.wallet.transactions.order", { number: toLocaleDigits(String(item.orderNumber), digits) }) }}</span>
              </div>
            </TableCell>
            <TableCell class="tabular-nums whitespace-nowrap">{{ money(item.expectedAmountToman) }}</TableCell>
            <TableCell class="whitespace-nowrap">{{ formatDateTime(item.openedAt, digits) }}</TableCell>
            <TableCell v-if="canOpenReconciliation" class="text-end">
              <NuxtLink :to="reconciliationPath(item.id)" class="text-sm font-medium underline-offset-4 hover:underline">{{ t("admin.wallets.detail.pending.openInReconciliation") }}</NuxtLink>
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </div>
  </section>
</template>
