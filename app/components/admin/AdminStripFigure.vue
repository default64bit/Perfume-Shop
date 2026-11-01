<script setup lang="ts">
import SalesSummaryFigure from "~/components/admin/dashboard/SalesSummaryFigure.vue";
import AccountsSparkline from "~/components/admin/dashboard/AccountsSparkline.vue";
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";
import type { StripFigure } from "~~/shared/schemas/admin-analytics";

// One figure of an analytics strip: the value with its change (or, for a "now" figure, the value alone), its fixed window
// under it, and an optional sparkline. A figure that matches a filter on its page is selectable: an invisible button covers it
// and says what it applies, so the whole figure is the target and its numbers are still read as a definition list.
const props = defineProps<{ stripKey: string; figure: StripFigure; selectable?: boolean }>();
const emit = defineEmits<{ select: [] }>();
const { t, num, money, decimal } = useAdminOrderFormat();
const label = computed(() => t(`admin.strips.${props.stripKey}.${props.figure.key}`));
const windowLabel = computed(() => t(`admin.strips.windows.${props.figure.window}`));
const nowText = computed(() => {
  if (props.figure.value === null) return "—";
  return props.figure.kind === "money" ? money(props.figure.value) : props.figure.kind === "hours" ? t("admin.dashboard.orderPipeline.hours", { n: decimal(props.figure.value) }) : num(props.figure.value);
});
const spoken = computed(() => t("admin.dashboard.newAccounts.sparkline", { days: num(props.figure.sparkline?.length ?? 0), total: num((props.figure.sparkline ?? []).reduce((sum, n) => sum + n, 0)) }));
</script>

<template>
  <div
    data-slot="strip-figure"
    :data-figure="figure.key"
    :data-window="figure.window"
    class="relative flex min-w-0 flex-col gap-1 rounded-lg"
    :class="selectable && 'hover:bg-muted/50 -m-2 p-2 transition-colors has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50'"
  >
    <dl class="m-0">
      <SalesSummaryFigure v-if="figure.window !== 'now'" :label="label" :kind="figure.kind" :value="figure.value" :previous="figure.previous" />
      <div v-else class="flex flex-col gap-0.5">
        <dt class="text-muted-foreground text-xs">{{ label }}</dt>
        <dd class="m-0"><span data-slot="strip-now-value" class="text-xl font-semibold tabular-nums" dir="auto">{{ nowText }}</span></dd>
      </div>
    </dl>
    <AccountsSparkline v-if="figure.sparkline" :counts="figure.sparkline" :label="spoken" />
    <p data-slot="strip-window" class="text-muted-foreground m-0 text-xs">{{ windowLabel }}</p>
    <button v-if="selectable" type="button" data-slot="strip-figure-select" class="absolute inset-0 rounded-lg outline-none" :aria-label="t('admin.strips.apply', { figure: label })" @click="emit('select')" />
  </div>
</template>
