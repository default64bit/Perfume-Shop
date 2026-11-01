<script setup lang="ts">
import { IconBellRinging } from "@tabler/icons-vue";
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";
import { useNeedsAttention } from "~/composables/admin/useAdminDashboard";
import type { NeedsAttentionRow } from "~~/shared/schemas/admin-dashboard";
import { waitingAge } from "~~/shared/utils/waiting-age";
import DashboardModuleCard from "./DashboardModuleCard.vue";
import DashboardNeedsAttentionRowBody from "./DashboardNeedsAttentionRowBody.vue";

// Needs attention (admin-dashboard spec "Needs attention"): the work waiting now, one row per queue the admin
// may open. Every row the admin may see is always shown; a zero row is muted and has no link; when every row is
// zero "All caught up" appears above them. A row with items shows how long its oldest one has waited. The rows
// and their counts come from the server, which counts them with the menu badges' own functions.
defineProps<{ index?: number }>();

const { t, num, localePath } = useAdminOrderFormat();
const query = useNeedsAttention();
// Message keys are camelCase; module and row keys are kebab-case.
const camel = (key: string) => key.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
const rows = computed(() => query.data.value?.rows ?? []);
const status = computed<"loading" | "error" | "ready">(() => (query.isError.value ? "error" : query.data.value ? "ready" : "loading"));
const caughtUp = computed(() => rows.value.length > 0 && rows.value.every((row) => row.count === 0));

// Where each row leads: the page whose queue it counts, on the tab or filter that shows the waiting items.
const LINKS: Record<string, { path: string; query?: Record<string, string> }> = {
  "payments-needing-review": { path: "/admin/payment-reconciliation" },
  "refunds-awaiting-completion": { path: "/admin/orders", query: { flag: "refund-pending" } },
  "paid-orders-awaiting-processing": { path: "/admin/orders", query: { tab: "all", state: "paid" } },
  "cancellation-requests": { path: "/admin/cancellation-requests" },
  "reviews-awaiting-moderation": { path: "/admin/reviews" },
  "contact-messages": { path: "/admin/shop-content", query: { tab: "messages" } },
};
const target = (row: NeedsAttentionRow) => {
  const link = LINKS[row.key]!;
  return { path: localePath(link.path), query: link.query };
};
const age = (iso: string) => {
  const { unit, n } = waitingAge(iso, new Date());
  return t("admin.dashboard.needsAttention.oldest", { age: t(`admin.dashboard.needsAttention.age.${unit}`, { n: num(n) }) });
};
</script>

<template>
  <DashboardModuleCard
    module-key="needs-attention"
    :title="t('admin.dashboard.modules.needsAttention')"
    :icon="IconBellRinging"
    :status="status"
    :updated-at="query.dataUpdatedAt.value || undefined"
    :refreshing="query.isFetching.value"
    :index="index"
    @refresh="query.refetch()"
  >
    <p v-if="caughtUp" data-slot="needs-attention-caught-up" class="mb-3 text-sm font-medium">{{ t("admin.dashboard.needsAttention.caughtUp") }}</p>
    <ul data-slot="needs-attention-rows" class="grid gap-1">
      <li v-for="row in rows" :key="row.key" data-slot="needs-attention-row" :data-row="row.key" :data-zero="row.count === 0 || undefined">
        <NuxtLink
          v-if="row.count > 0"
          :to="target(row)"
          class="hover:bg-accent focus-visible:ring-ring/50 flex items-center justify-between gap-3 rounded-md px-2 py-1.5 outline-none focus-visible:ring-3"
        >
          <DashboardNeedsAttentionRowBody :row="row" :label="t(`admin.dashboard.needsAttention.rows.${camel(row.key)}`)" :age="row.oldestAt ? age(row.oldestAt) : null" :bank-details="row.waitingForBankDetails ? t('admin.dashboard.needsAttention.bankDetails', { count: num(row.waitingForBankDetails) }) : null" />
        </NuxtLink>
        <div v-else class="text-muted-foreground flex items-center justify-between gap-3 px-2 py-1.5">
          <DashboardNeedsAttentionRowBody :row="row" :label="t(`admin.dashboard.needsAttention.rows.${camel(row.key)}`)" :age="null" :bank-details="null" />
        </div>
      </li>
    </ul>
  </DashboardModuleCard>
</template>
