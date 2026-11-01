<script setup lang="ts">
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import AdminDayInput from "~/components/admin/AdminDayInput.vue";
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";
import { RANGE_PRESET_KEYS, type RangePresetKey } from "~~/shared/constants/analytics";
import type { BucketSize } from "~~/shared/utils/chart-buckets";
import { formatDate } from "~~/shared/utils/format-date";
import { bucketOptions, customRangeError, effectiveBucket, type ReportToolbarState } from "~~/shared/utils/report-query";

// The shared Reports toolbar (`.specs/admin-analytics/spec.md` "Reports page layout"): range presets and Custom (From and To
// from the shared date control, ≤ 2 years, not after today) with the resolved dates beside them, the bucket switch
// offering only the sizes that suit the range, Compare (on by default), "Updated" and Refresh. The state lives in the URL
// (the page owns it); this component only reports what the admin changed.
const props = defineProps<{ state: ReportToolbarState; period: { from: string; to: string } | null; days: number; updatedAt?: number; refreshing?: boolean }>();
const emit = defineEmits<{ "update:state": [state: ReportToolbarState]; refresh: [] }>();
const { t, digits } = useAdminOrderFormat();

const PRESET_NAMES: Record<RangePresetKey, string> = {
  today: "today",
  yesterday: "yesterday",
  "last-7-days": "last7Days",
  "last-30-days": "last30Days",
  "last-90-days": "last90Days",
  "this-week": "thisWeek",
  "this-month": "thisMonth",
  "last-month": "lastMonth",
  "this-year": "thisYear",
};
const CUSTOM = "custom";
const rangeValue = computed(() => (props.state.range.kind === "custom" ? CUSTOM : props.state.range.key));
const options = computed(() => bucketOptions(props.days));
const bucketValue = computed(() => (props.state.by ? effectiveBucket(props.state.by, props.days) : "auto"));
const day = (iso: string) => formatDate(new Date(`${iso}T12:00:00Z`), digits.value);
const resolved = computed(() => (props.period ? t("admin.reports.toolbar.resolved", { from: day(props.period.from), to: day(props.period.to) }) : ""));
const updated = computed(() => {
  if (!props.updatedAt) return "";
  const time = new Intl.DateTimeFormat(digits.value === "fa" ? "fa-IR" : "en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Tehran" }).format(new Date(props.updatedAt));
  return t("admin.reports.toolbar.updated", { time });
});

// Custom range: the two ends are typed in a draft and applied when both are set and valid.
const draftFrom = ref(props.state.range.kind === "custom" ? props.state.range.from : "");
const draftTo = ref(props.state.range.kind === "custom" ? props.state.range.to : "");
const customOpen = ref(props.state.range.kind === "custom");
watch(() => props.state.range, (range) => {
  if (range.kind === "custom") {
    draftFrom.value = range.from;
    draftTo.value = range.to;
    customOpen.value = true;
  } else customOpen.value = false;
});
const rangeError = computed(() => {
  if (!draftFrom.value || !draftTo.value) return "";
  const problem = customRangeError(draftFrom.value, draftTo.value);
  return problem === "order" ? t("admin.reports.rangeError.order") : problem === "future" ? t("admin.reports.rangeError.future") : problem === "too-long" ? t("admin.reports.rangeError.tooLong") : "";
});

function chooseRange(value: unknown) {
  if (typeof value !== "string") return;
  if (value === CUSTOM) {
    customOpen.value = true;
    if (draftFrom.value && draftTo.value && !rangeError.value) emit("update:state", { ...props.state, range: { kind: "custom", from: draftFrom.value, to: draftTo.value } });
    return;
  }
  const key = RANGE_PRESET_KEYS.find((candidate) => candidate === value);
  if (key) emit("update:state", { ...props.state, range: { kind: "preset", key } });
}
function applyCustom() {
  if (!draftFrom.value || !draftTo.value || rangeError.value) return;
  emit("update:state", { ...props.state, range: { kind: "custom", from: draftFrom.value, to: draftTo.value } });
}
watch([draftFrom, draftTo], applyCustom);
function chooseBucket(value: unknown) {
  emit("update:state", { ...props.state, by: value === "day" || value === "week" || value === "month" ? (value as BucketSize) : null });
}
const compareId = useId();
</script>

<template>
  <div data-slot="reports-toolbar" role="group" :aria-label="t('admin.reports.toolbar.label')" class="flex flex-col gap-3">
    <div class="flex flex-wrap items-end gap-x-4 gap-y-3">
      <div class="flex flex-col gap-1">
        <span class="text-muted-foreground text-xs">{{ t("admin.reports.toolbar.range") }}</span>
        <Select :model-value="rangeValue" @update:model-value="chooseRange">
          <SelectTrigger data-slot="reports-range" class="w-44" :aria-label="t('admin.reports.toolbar.range')">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem v-for="key in RANGE_PRESET_KEYS" :key="key" :value="key">{{ t(`admin.reports.range.${PRESET_NAMES[key]}`) }}</SelectItem>
            <SelectItem :value="CUSTOM">{{ t("admin.reports.toolbar.custom") }}</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <template v-if="customOpen">
        <div class="flex flex-col gap-1">
          <span class="text-muted-foreground text-xs">{{ t("admin.reports.toolbar.from") }}</span>
          <AdminDayInput v-model="draftFrom" :label="t('admin.reports.toolbar.from')" :placeholder="t('admin.reports.toolbar.pickDay')" :clear-label="t('admin.reports.toolbar.clear')" />
        </div>
        <div class="flex flex-col gap-1">
          <span class="text-muted-foreground text-xs">{{ t("admin.reports.toolbar.to") }}</span>
          <AdminDayInput v-model="draftTo" :label="t('admin.reports.toolbar.to')" :placeholder="t('admin.reports.toolbar.pickDay')" :clear-label="t('admin.reports.toolbar.clear')" />
        </div>
      </template>
      <div class="flex flex-col gap-1">
        <span class="text-muted-foreground text-xs">{{ t("admin.reports.toolbar.bucket") }}</span>
        <Select :model-value="bucketValue" @update:model-value="chooseBucket">
          <SelectTrigger data-slot="reports-bucket" class="w-36" :aria-label="t('admin.reports.toolbar.bucket')">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="auto">{{ t("admin.reports.toolbar.bucketAuto") }}</SelectItem>
            <SelectItem v-for="size in options" :key="size" :value="size">{{ t(`admin.reports.bucket.${size}`) }}</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div class="flex items-center gap-2 pb-2 text-sm">
        <Switch :id="compareId" data-slot="reports-compare" :model-value="state.compare" @update:model-value="emit('update:state', { ...state, compare: $event === true })" />
        <label :for="compareId">{{ t("admin.reports.toolbar.compare") }}</label>
      </div>
    </div>
    <p v-if="rangeError" data-slot="reports-range-error" role="alert" class="text-destructive m-0 text-sm">{{ rangeError }}</p>
    <div class="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
      <span data-slot="reports-resolved" class="tabular-nums" dir="auto">{{ resolved }}</span>
      <span data-slot="reports-updated" class="tabular-nums">{{ updated }}</span>
      <Button type="button" variant="outline" size="sm" data-slot="reports-refresh" :disabled="refreshing" @click="emit('refresh')">
        {{ refreshing ? t("admin.reports.toolbar.refreshing") : t("admin.reports.toolbar.refresh") }}
      </Button>
    </div>
  </div>
</template>
