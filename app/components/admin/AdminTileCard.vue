<script setup lang="ts">
import { cn } from "@/lib/utils";
import { ADMIN_TINT_CLASS } from "~/components/admin/admin-nav-icons";
import AdminCardFacts from "./AdminCardFacts.vue";
import type { AdminCardFact } from "./admin-list-view";

// A narrow admin card with a picture on top (the "tiles" card layout): the record's image fills the top
// area behind its headline (darkened so the headline stays readable), or the section tint when it has
// none; the actions menu sits in the top corner, and the name, badges and facts below. Used by Promotions.
defineProps<{
  title: string;
  headline: string;
  image?: { url: string; alt: string } | null;
  facts: AdminCardFact[];
}>();
</script>

<template>
  <article data-slot="tile-card" class="bg-card text-card-foreground ring-foreground/10 relative flex w-full min-w-0 flex-col overflow-hidden rounded-xl ring-1">
    <div :class="cn('relative flex h-28 items-center justify-center', !image && ADMIN_TINT_CLASS)" data-slot="tile-top">
      <template v-if="image">
        <NuxtImg :src="image.url" :alt="image.alt" loading="lazy" sizes="sm:100vw md:50vw lg:480px" class="absolute inset-0 size-full object-cover" />
        <div class="absolute inset-0 bg-black/45" aria-hidden="true" />
      </template>
      <span :class="cn('relative text-3xl font-semibold tabular-nums', image && 'text-white drop-shadow')">{{ headline }}</span>
      <div v-if="$slots.actions" class="bg-background/80 absolute end-2 top-2 rounded-md backdrop-blur"><slot name="actions" /></div>
    </div>
    <div class="flex flex-1 flex-col gap-2 p-4">
      <div class="flex min-w-0 flex-wrap items-center gap-1.5">
        <h2 class="truncate text-sm font-medium">{{ title }}</h2>
        <slot name="badges" />
      </div>
      <AdminCardFacts :facts="facts" layout="list" />
    </div>
  </article>
</template>
