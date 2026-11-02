<script setup lang="ts">
import { IconChevronDown, IconRefresh } from "@tabler/icons-vue";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { useOpenReportLink } from "~/composables/admin/useAdminReports";
import { useAdminStrip } from "~/composables/admin/useAdminStrip";
import { STRIP_REPORTS, type StripKey } from "~~/shared/constants/analytics";
import { formatTime } from "~~/shared/utils/format-date";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import AdminStripFigure from "./AdminStripFigure.vue";

// The analytics strip of an admin page (`.specs/admin-analytics/spec.md` "Analytics strips on admin pages"): up to four figures
// under the page header, each with its fixed window and none following the page's search or filters. It has the module states
// (a skeleton, "Couldn't load" with Retry for the strip only, then the figures), "Updated HH:MM" with Refresh and "Open report"
// when the admin may open the matching report. On a phone it folds into an "Insights" row that is closed by default; whether it
// is open is remembered in this browser only, as a convenience. `selectable` names the figures that apply a filter of the page.
const props = defineProps<{ stripKey: StripKey; /** The record a Product, Discount code or Promotion strip is about. */ id?: string; selectable?: readonly string[] }>();
const emit = defineEmits<{ select: [figureKey: string] }>();
const { t, locale } = useI18n();
const lang = computed(() => (locale.value === "en" ? "en" : "fa"));
const query = useAdminStrip(props.stripKey, () => props.id);
const report = STRIP_REPORTS[props.stripKey];
const noLink = computed(() => null);
const reportLink = report ? useOpenReportLink(report, "last-30-days") : noLink;
const status = computed<"loading" | "error" | "ready">(() => (query.data.value ? "ready" : query.isError.value ? "error" : "loading"));
const updated = computed(() => (query.dataUpdatedAt.value ? toLocaleDigits(formatTime(new Date(query.dataUpdatedAt.value), lang.value), lang.value) : null));
// Spins on a refetch of figures already shown; the first load (which also starts during hydration) shows the skeleton instead.
const refreshing = computed(() => query.isFetching.value && !!query.data.value);
const bodyId = useId();

const STORAGE_KEY = "admin-insights-open";
const open = ref(false);
// Read after hydration so the server and the first client render agree (closed); storage can be missing or blocked.
onMounted(() => {
  try {
    open.value = localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    /* private window or blocked storage: stay closed */
  }
});
const toggle = () => {
  open.value = !open.value;
  try {
    localStorage.setItem(STORAGE_KEY, open.value ? "1" : "0");
  } catch {
    /* a convenience only */
  }
};
</script>

<template>
  <section data-slot="analytics-strip" :data-strip="stripKey" :data-status="status" :aria-label="t('admin.strips.label')" class="flex flex-col gap-2">
    <Button type="button" variant="outline" data-slot="analytics-strip-toggle" class="justify-between md:hidden" :aria-expanded="open" :aria-controls="bodyId" @click="toggle">
      {{ t("admin.strips.insights") }}
      <IconChevronDown class="size-4 transition-transform motion-reduce:transition-none" :class="open && 'rotate-180'" aria-hidden="true" />
    </Button>
    <Card :id="bodyId" data-slot="analytics-strip-body" :class="cn('gap-3 py-4', !open && 'max-md:hidden')">
      <CardContent class="px-4">
        <div v-if="status === 'loading'" data-slot="analytics-strip-loading" role="status" :aria-label="t('admin.dashboard.module.loading')" class="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <div v-for="n in 4" :key="n" class="grid gap-1.5">
            <Skeleton class="h-3 w-24" />
            <Skeleton class="h-6 w-full" />
          </div>
        </div>
        <div v-else-if="status === 'error'" data-slot="analytics-strip-error" role="alert" class="flex flex-col items-start gap-3">
          <p class="text-muted-foreground m-0 text-sm">{{ t("admin.dashboard.module.error") }}</p>
          <Button type="button" variant="outline" size="sm" data-slot="analytics-strip-retry" @click="query.refetch()">{{ t("admin.dashboard.module.retry") }}</Button>
        </div>
        <div v-else data-slot="analytics-strip-figures" class="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <AdminStripFigure v-for="figure in query.data.value?.figures ?? []" :key="figure.key" :strip-key="stripKey" :figure="figure" :selectable="selectable?.includes(figure.key)" @select="emit('select', figure.key)" />
        </div>
      </CardContent>
      <CardFooter class="text-muted-foreground flex flex-wrap items-center justify-between gap-2 px-4 text-xs">
        <span data-slot="analytics-strip-updated" class="tabular-nums">{{ updated ? t("admin.dashboard.module.updated", { time: updated }) : "" }}</span>
        <div class="flex items-center gap-2">
          <NuxtLink v-if="reportLink" :to="reportLink" data-slot="analytics-strip-report-link" class="hover:text-foreground underline-offset-4 hover:underline">{{ t("admin.reports.openReport") }}</NuxtLink>
          <Button type="button" variant="ghost" size="sm" data-slot="analytics-strip-refresh" :disabled="query.isFetching.value || status === 'loading'" @click="query.refetch()">
            <IconRefresh class="size-4" :class="refreshing && 'animate-spin motion-reduce:animate-none'" aria-hidden="true" />
            {{ t("admin.dashboard.module.refresh") }}
          </Button>
        </div>
      </CardFooter>
    </Card>
  </section>
</template>
