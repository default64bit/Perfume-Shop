<script setup lang="ts">
import type { RouteLocationRaw } from "vue-router";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";

// A breakdown table of a report (`.specs/admin-analytics/spec.md` "Reports page layout"): a card with a title, a table that
// scrolls sideways inside it on a phone, an optional proportional bar after the first value, a footnote and the
// "Nothing in this range yet" line when there are no rows. The first cell of a row is its header and may link to the admin
// page of what it names; the other cells arrive formatted.
withDefaults(
  defineProps<{
    title: string;
    slotName: string;
    columns: string[];
    rows: { key: string; to?: RouteLocationRaw | null; cells: string[]; bar?: number }[];
    footnote?: string;
    empty?: string;
  }>(),
  { footnote: undefined, empty: undefined },
);
const { t } = useAdminOrderFormat();
</script>

<template>
  <Card :data-slot="slotName" class="min-w-0">
    <CardHeader><CardTitle class="text-base">{{ title }}</CardTitle></CardHeader>
    <CardContent class="flex flex-col gap-2 overflow-x-auto">
      <p v-if="rows.length === 0" data-slot="report-nothing" class="text-muted-foreground m-0 text-sm">{{ empty ?? t("admin.reports.nothing") }}</p>
      <table v-else class="w-full min-w-72 text-sm">
        <thead>
          <tr class="text-muted-foreground text-xs">
            <th v-for="(column, index) in columns" :key="column" scope="col" class="py-1 font-medium" :class="index === 0 ? 'text-start' : 'text-end'">{{ column }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row.key" data-slot="report-row" class="border-t">
            <th scope="row" class="py-1 text-start font-normal">
              <NuxtLink v-if="row.to" :to="row.to" data-slot="report-row-link" class="underline-offset-4 hover:underline">{{ row.cells[0] }}</NuxtLink>
              <template v-else>{{ row.cells[0] }}</template>
            </th>
            <td v-for="(cell, index) in row.cells.slice(1)" :key="index" class="py-1 text-end tabular-nums" dir="auto">
              {{ cell }}
              <span v-if="index === 0 && row.bar !== undefined" class="bg-primary/60 ms-2 inline-block h-1.5 rounded-full align-middle" :style="{ width: `${Math.round(row.bar * 48)}px` }" aria-hidden="true" />
            </td>
          </tr>
        </tbody>
      </table>
      <p v-if="footnote" data-slot="report-footnote" class="text-muted-foreground m-0 text-xs">{{ footnote }}</p>
    </CardContent>
  </Card>
</template>
