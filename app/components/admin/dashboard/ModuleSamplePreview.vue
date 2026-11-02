<script setup lang="ts">
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";
import { useChartStyle } from "~/composables/admin/useChartStyle";
import AccountsSparkline from "./AccountsSparkline.vue";
import ChartStyleThumbnail from "./ChartStyleThumbnail.vue";
import MicroBar from "./MicroBar.vue";
import PaymentRateFigure from "./PaymentRateFigure.vue";
import SalesSummaryFigure from "./SalesSummaryFigure.vue";

// The sample inside a Choose modules card (admin-dashboard spec "Choose modules"): a small drawing of the module with
// FIXED illustrative numbers, in the admin's Chart style (the same figure, ring, micro-bar and sparkline parts the
// real modules use). It never reads shop data, has no links and is hidden from assistive technology: the card's
// checkbox and the visible "Sample" label are what carry the meaning.
const props = defineProps<{ moduleKey: string }>();
const { t, num } = useAdminOrderFormat();
const style = useChartStyle();
const SPARK = [2, 3, 2, 5, 4, 6, 5, 8] as const;
const PIPELINE = [3, 7, 4, 2] as const;
const TOP = [12, 8, 5] as const;
const kind = computed(() => {
  switch (props.moduleKey) {
    case "needs-attention":
      return "attention";
    case "sales-trend":
      return "bars";
    case "order-pipeline":
      return "pipeline";
    case "top-perfumes":
      return "ranking";
    case "new-accounts":
      return "sparkline";
    case "payment-health":
      return "rates";
    case "reviews":
      return "reviews";
    default:
      return "figures";
  }
});
</script>

<template>
  <div data-slot="module-sample" :data-sample-kind="kind" :data-chart-style="style" aria-hidden="true" inert class="pointer-events-none flex min-h-24 flex-col justify-center gap-2 text-sm select-none">
    <ul v-if="kind === 'attention'" class="m-0 grid list-none gap-1 p-0">
      <li v-for="(row, i) in ['paymentsNeedingReview', 'paidOrdersAwaitingProcessing', 'cancellationRequests']" :key="row" class="flex items-center justify-between gap-3">
        <span class="text-xs">{{ t(`admin.dashboard.needsAttention.rows.${row}`) }}</span>
        <span class="font-semibold tabular-nums">{{ num([2, 5, 1][i]!) }}</span>
      </li>
    </ul>
    <div v-else-if="kind === 'bars'" class="flex justify-center"><ChartStyleThumbnail :style="style" class="!h-16 !w-full max-w-60" /></div>
    <ul v-else-if="kind === 'pipeline'" class="m-0 grid list-none gap-1 p-0">
      <li v-for="(count, i) in PIPELINE" :key="i" class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span class="text-xs">{{ t(`admin.orders.states.${['paid', 'processing', 'shipped', 'delivered'][i]}`) }}</span>
        <span class="font-semibold tabular-nums">{{ num(count) }}</span>
        <MicroBar v-if="style === 'pro'" :value="count" :max="7" class="basis-full" />
      </li>
    </ul>
    <ol v-else-if="kind === 'ranking'" class="m-0 grid list-none gap-1.5 p-0">
      <li v-for="(bottles, i) in TOP" :key="i" class="flex flex-col gap-1">
        <span class="flex items-center justify-between gap-3 text-xs">
          <span>{{ num(i + 1) }}</span>
          <span class="font-semibold tabular-nums">{{ t("admin.dashboard.topPerfumes.bottles", { n: num(bottles) }, bottles) }}</span>
        </span>
        <MicroBar v-if="style === 'pro'" :value="bottles" :max="12" />
      </li>
    </ol>
    <div v-else-if="kind === 'sparkline'" class="grid gap-2">
      <dl class="m-0"><SalesSummaryFigure :label="t('admin.dashboard.newAccounts.newAccounts')" kind="count" :value="18" :previous="12" /></dl>
      <AccountsSparkline :counts="SPARK" label="" />
    </div>
    <dl v-else-if="kind === 'rates'" class="m-0 grid gap-3">
      <PaymentRateFigure :label="t('admin.dashboard.paymentHealth.completion')" :value="72.5" :previous="69" />
      <PaymentRateFigure :label="t('admin.dashboard.paymentHealth.gatewaySuccess')" :value="90" :previous="95.5" />
    </dl>
    <dl v-else-if="kind === 'reviews'" class="m-0 grid gap-2">
      <SalesSummaryFigure :label="t('admin.dashboard.reviews.average')" kind="count" :value="4" :previous="3" />
    </dl>
    <dl v-else class="m-0 grid gap-3">
      <SalesSummaryFigure :label="t('admin.dashboard.salesSummary.netSales')" kind="money" :value="12_400_000" :previous="10_000_000" />
      <SalesSummaryFigure :label="t('admin.dashboard.salesSummary.paidOrders')" kind="count" :value="24" :previous="26" />
    </dl>
  </div>
</template>
