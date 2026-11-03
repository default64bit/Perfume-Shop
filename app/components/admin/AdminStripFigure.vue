<script setup lang="ts">
import { messageKey } from "~~/shared/utils/message-key";
import SalesSummaryFigure from "~/components/admin/dashboard/SalesSummaryFigure.vue";
import AccountsSparkline from "~/components/admin/dashboard/AccountsSparkline.vue";
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";
import type { StripFigure } from "~~/shared/schemas/admin-analytics";
import { waitingAge } from "~~/shared/utils/waiting-age";

// One figure of an analytics strip: the value with its change (or, for a "now" figure, the value alone), its fixed window
// under it, and an optional sparkline. A figure that matches a filter on its page is selectable: an invisible button covers it
// and says what it applies, so the whole figure is the target and its numbers are still read as a definition list.
const props = defineProps<{ stripKey: string; figure: StripFigure; selectable?: boolean }>();
const emit = defineEmits<{ select: [] }>();
const { t, te, num, money, decimal } = useAdminOrderFormat();
const camel = (key: string) => key.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
const label = computed(() => t(`admin.strips.${camel(props.stripKey)}.${props.figure.key}`));
const windowLabel = computed(() => t(`admin.strips.windows.${messageKey(props.figure.window)}`));
// A figure shows its change only over a window that has a period before it; a rate, an average and a reason are shown as they are.
const compared = computed(() => ["today", "last-30-days"].includes(props.figure.window) && ["money", "count", "hours"].includes(props.figure.kind));
const plainText = computed(() => {
  const { kind, value } = props.figure;
  if (kind === "reason") return props.figure.text ? reasonLabel(props.figure.text) : "—";
  if (value === null) return "—";
  if (kind === "money") return money(value);
  if (kind === "hours") return t("admin.dashboard.orderPipeline.hours", { n: decimal(value) });
  if (kind === "percent") return `${decimal(value)}%`;
  if (kind === "ranking") return decimal(value);
  return num(value);
});
const reasonLabel = (reason: string) => {
  const key = `profile.orders.dialog.cancellationForm.reasons.${reason.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase())}`;
  return te(key) ? t(key) : reason;
};
// "Oldest 3 days" under a queue figure, and the count behind an average ranking.
const detail = computed(() => {
  if (props.figure.oldestAt) {
    const { unit, n } = waitingAge(props.figure.oldestAt, new Date());
    return t("admin.dashboard.needsAttention.oldest", { age: t(`admin.dashboard.needsAttention.age.${unit}`, { n: num(n) }) });
  }
  if (props.figure.kind === "ranking" && props.figure.count !== undefined) return t("admin.dashboard.reviews.count", { n: num(props.figure.count) }, props.figure.count);
  return null;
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
      <SalesSummaryFigure v-if="compared" :label="label" :kind="(figure.kind as 'money' | 'count' | 'hours')" :value="figure.value" :previous="figure.previous" />
      <div v-else class="flex flex-col gap-0.5">
        <dt class="text-muted-foreground text-xs">{{ label }}</dt>
        <dd class="m-0"><span data-slot="strip-now-value" class="text-xl font-semibold tabular-nums" dir="auto">{{ plainText }}</span></dd>
      </div>
    </dl>
    <AccountsSparkline v-if="figure.sparkline" :counts="figure.sparkline" :label="spoken" />
    <p v-if="detail" data-slot="strip-detail" class="text-muted-foreground m-0 text-xs">{{ detail }}</p>
    <p data-slot="strip-window" class="text-muted-foreground m-0 text-xs">{{ windowLabel }}</p>
    <button v-if="selectable" type="button" data-slot="strip-figure-select" class="absolute inset-0 rounded-lg outline-none" :aria-label="t('admin.strips.apply', { figure: label })" @click="emit('select')" />
  </div>
</template>
