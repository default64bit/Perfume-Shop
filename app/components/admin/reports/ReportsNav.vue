<script setup lang="ts">
import { IconChartBar } from "@tabler/icons-vue";
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";
import type { ReportKey } from "~~/shared/constants/analytics";

// The report switcher (`.specs/admin-analytics/spec.md` "Reports page layout"): a side list at 1024 px and wider (the current
// report has `aria-current="page"`), tabs that scroll sideways below it. Both are links, so the shared toolbar state
// (the `query`) travels with the switch.
defineProps<{ reports: readonly ReportKey[]; current: ReportKey; query: Record<string, string> }>();
const { t, localePath } = useAdminOrderFormat();
const to = (report: ReportKey, query: Record<string, string>) => ({ path: localePath("/admin/reports"), query: { report, ...query } });
</script>

<template>
  <nav :aria-label="t('admin.reports.list')" data-slot="reports-nav">
    <ul data-slot="reports-side-list" class="m-0 hidden list-none flex-col gap-1 p-0 lg:flex">
      <li v-for="report in reports" :key="report">
        <NuxtLink
          :to="to(report, query)"
          :aria-current="report === current ? 'page' : undefined"
          data-slot="reports-nav-link"
          :data-report="report"
          class="hover:bg-accent aria-[current=page]:bg-accent aria-[current=page]:font-medium flex items-center gap-2 rounded-md px-3 py-2 text-sm no-underline"
        >
          <IconChartBar class="size-4 shrink-0" aria-hidden="true" />
          {{ t(`admin.reports.names.${report}`) }}
        </NuxtLink>
      </li>
    </ul>
    <ul data-slot="reports-tabs" class="m-0 flex list-none gap-1 overflow-x-auto p-0 pb-1 lg:hidden">
      <li v-for="report in reports" :key="report" class="shrink-0">
        <NuxtLink
          :to="to(report, query)"
          :aria-current="report === current ? 'page' : undefined"
          data-slot="reports-nav-tab"
          :data-report="report"
          class="hover:bg-accent aria-[current=page]:border-primary aria-[current=page]:font-medium inline-flex items-center gap-2 rounded-md border border-transparent px-3 py-2 text-sm whitespace-nowrap no-underline"
        >
          <IconChartBar class="size-4 shrink-0" aria-hidden="true" />
          {{ t(`admin.reports.names.${report}`) }}
        </NuxtLink>
      </li>
    </ul>
  </nav>
</template>
