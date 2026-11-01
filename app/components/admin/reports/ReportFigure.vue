<script setup lang="ts">
import type { RouteLocationRaw } from "vue-router";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import PaymentRateFigure from "~/components/admin/dashboard/PaymentRateFigure.vue";
import SalesSummaryFigure from "~/components/admin/dashboard/SalesSummaryFigure.vue";
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";

// One headline figure of a report (`.specs/admin-analytics/spec.md` "Reports page layout"): the label, the value and its
// change from the previous period. A "now" figure carries a "now" badge and no change. `display` replaces the formatted
// value of a now figure (an age), `sub` is a line under it, and `link` opens the admin list the figure matches.
const props = defineProps<{
  id: string;
  label: string;
  kind: "money" | "count" | "hours" | "percent";
  value: number | null;
  previous?: number | null;
  now?: boolean;
  display?: string;
  lowerIsBetter?: boolean;
  sub?: string;
  emptyText?: string;
  link?: { to: RouteLocationRaw; label: string } | null;
}>();
const { t, num, money } = useAdminOrderFormat();
const minus = (text: string) => text.replace(/^-/, "−");
const nowText = computed(() => {
  if (props.display !== undefined) return props.display;
  if (props.value === null) return "—";
  return props.kind === "money" ? minus(money(props.value)) : num(props.value);
});
</script>

<template>
  <Card data-slot="report-figure" :data-figure="id" class="gap-1 p-4">
    <dl class="m-0">
      <PaymentRateFigure v-if="kind === 'percent' && !now" :label="label" :value="value" :previous="previous ?? null" :empty="emptyText ?? t('admin.reports.noRate')" :lower-is-better="lowerIsBetter" />
      <SalesSummaryFigure v-else-if="!now && kind !== 'percent'" :label="label" :kind="kind" :value="value" :previous="previous ?? null" :lower-is-better="lowerIsBetter" />
      <div v-else data-slot="report-now-figure" class="flex flex-col gap-0.5">
        <dt class="text-muted-foreground text-xs">{{ label }}</dt>
        <dd class="m-0 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
          <span data-slot="report-now-value" class="text-xl font-semibold tabular-nums" dir="auto">{{ nowText }}</span>
          <Badge variant="secondary" data-slot="report-now-badge">{{ t("admin.reports.now") }}</Badge>
        </dd>
      </div>
    </dl>
    <p v-if="sub" data-slot="report-figure-sub" class="text-muted-foreground m-0 text-xs">{{ sub }}</p>
    <NuxtLink v-if="link" :to="link.to" data-slot="report-figure-link" class="text-muted-foreground hover:text-foreground text-xs underline-offset-4 hover:underline">{{ link.label }}</NuxtLink>
  </Card>
</template>
