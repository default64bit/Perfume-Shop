<script setup lang="ts">
import type { Component } from "vue";
import type { DashboardWidth } from "~~/shared/constants/dashboard-modules";
import type { DashboardLayoutEntry } from "~~/shared/utils/dashboard-layout";
import CancellationsModule from "./CancellationsModule.vue";
import CustomersModule from "./CustomersModule.vue";
import DiscountsPromotionsModule from "./DiscountsPromotionsModule.vue";
import NeedsAttentionModule from "./NeedsAttentionModule.vue";
import OrderPipelineModule from "./OrderPipelineModule.vue";
import NewAccountsModule from "./NewAccountsModule.vue";
import PaymentHealthModule from "./PaymentHealthModule.vue";
import ReviewsModule from "./ReviewsModule.vue";
import SalesSummaryModule from "./SalesSummaryModule.vue";
import SalesTrendModule from "./SalesTrendModule.vue";
import TopPerfumesModule from "./TopPerfumesModule.vue";
import WalletModule from "./WalletModule.vue";

// The module grid (admin-dashboard spec "Grid"): 6 columns at `lg` and up (a third is 2, a half 3, a full row
// 6), 2 on tablets (a third and a half take 1, a full row 2) and 1 on phones, in the same order. Column spans
// are classes, never server-rendered `style` attributes. Each module slice registers its component here.
defineProps<{ modules: readonly DashboardLayoutEntry[] }>();
const { t } = useI18n();

const COMPONENTS: Record<string, Component> = {
  "needs-attention": NeedsAttentionModule,
  "sales-summary": SalesSummaryModule,
  "order-pipeline": OrderPipelineModule,
  "payment-health": PaymentHealthModule,
  "sales-trend": SalesTrendModule,
  "top-perfumes": TopPerfumesModule,
  customers: CustomersModule,
  "new-accounts": NewAccountsModule,
  cancellations: CancellationsModule,
  wallet: WalletModule,
  "discounts-promotions": DiscountsPromotionsModule,
  reviews: ReviewsModule,
};
// Literal classes so Tailwind finds them.
const SPAN: Record<DashboardWidth, string> = {
  third: "md:col-span-1 lg:col-span-2",
  half: "md:col-span-1 lg:col-span-3",
  full: "md:col-span-2 lg:col-span-6",
};
</script>

<template>
  <ul data-slot="dashboard-grid" :aria-label="t('admin.dashboard.grid')" class="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-6">
    <li v-for="(entry, index) in modules" :key="entry.key" :data-module="entry.key" :data-width="entry.width" :class="SPAN[entry.width]">
      <component :is="COMPONENTS[entry.key]" v-if="COMPONENTS[entry.key]" :index="index" />
    </li>
  </ul>
</template>
