<script setup lang="ts">
import { resolveComponent } from "vue";
import { cn } from "@/lib/utils";
import AdminCardFacts from "./AdminCardFacts.vue";
import type { AdminCardFact } from "./admin-list-view";

// A medium admin card (the "stats" card layout): optional picture, name and second name with the actions
// menu at the end, one headline number, the facts in two columns and a muted footer line (usually the
// updated date). Used by Scent notes, Occasions and Roles. With `to` the name is a link that covers the whole
// card, as a Roles table row opens the role.
defineProps<{
  title: string;
  subtitle?: string;
  to?: string;
  metric?: { value: string; label: string };
  facts?: AdminCardFact[];
  footer?: string;
}>();
const NuxtLink = resolveComponent("NuxtLink");
</script>

<template>
  <article data-slot="stat-card" class="bg-card text-card-foreground ring-foreground/10 relative flex w-full min-w-0 flex-col rounded-xl shadow-xs ring-1 has-[a:focus-visible]:ring-ring/50 has-[a:focus-visible]:ring-3">
    <div class="flex items-start gap-3 p-4 pb-2">
      <slot name="media" />
      <div class="flex min-w-0 flex-1 flex-col">
        <h2 class="truncate text-base font-semibold">
          <component :is="NuxtLink" v-if="to" :to="to" class="outline-none after:absolute after:inset-0 after:rounded-xl hover:underline">{{ title }}</component>
          <template v-else>{{ title }}</template>
        </h2>
        <span v-if="subtitle" class="text-muted-foreground truncate text-xs">{{ subtitle }}</span>
      </div>
      <div v-if="$slots.actions" class="relative -me-2 -mt-1 shrink-0"><slot name="actions" /></div>
    </div>
    <div v-if="metric || $slots.badges" class="flex flex-wrap items-end justify-between gap-2 px-4 pb-3">
      <p v-if="metric" class="flex items-baseline gap-1.5" data-slot="card-metric">
        <span class="text-3xl font-semibold tabular-nums">{{ metric.value }}</span>
        <span class="text-muted-foreground text-xs">{{ metric.label }}</span>
      </p>
      <div class="flex flex-wrap gap-1"><slot name="badges" /></div>
    </div>
    <AdminCardFacts v-if="facts?.length" :facts="facts" layout="grid" class="border-t px-4 py-3" />
    <p v-if="footer" :class="cn('text-muted-foreground bg-muted/40 mt-auto rounded-b-xl border-t px-4 py-2 text-xs')">{{ footer }}</p>
  </article>
</template>
