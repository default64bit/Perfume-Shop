<script setup lang="ts">
import type { MenuEntry } from "~~/shared/schemas/catalog-menu";

// Landing "Choose a note" section (landing spec): one link per scent note to the catalog filtered by
// that note. The selection comes from the feed; an empty list (or a failed section, which the page
// passes as empty) renders nothing at all, not even the heading's spacing.
defineProps<{ notes: MenuEntry[] }>();

const { t, locale } = useI18n();
const routes = useShopRoutes();
const nameOf = (name: { fa: string; en: string }) => (locale.value === "en" ? name.en || name.fa : name.fa || name.en);
const altOf = (alt: { fa: string; en: string }) => (locale.value === "en" ? alt.en : alt.fa);
const initialOf = (name: { fa: string; en: string }) => [...nameOf(name)][0] ?? "";
</script>

<template>
  <section v-if="notes.length > 0" v-hydrated class="mx-auto max-w-5xl px-6 py-16" aria-labelledby="landing-notes-title">
    <header class="text-center">
      <h2 id="landing-notes-title" class="text-3xl font-semibold text-balance md:text-4xl">{{ t("landing.notes.title") }}</h2>
      <p class="text-shop-muted mt-3 text-sm">{{ t("landing.notes.subline") }}</p>
    </header>
    <ul class="mt-10 flex flex-wrap justify-center gap-3">
      <li v-for="note in notes" :key="note.id">
        <NuxtLink
          :to="routes.shopNote(note.id)"
          class="bg-shop-surface text-shop-ink border-shop-line rounded-shop-pill hover:bg-shop-inverse hover:text-shop-inverse-ink focus-visible:bg-shop-inverse focus-visible:text-shop-inverse-ink focus-visible:ring-shop-ring active:bg-shop-inverse active:text-shop-inverse-ink inline-flex h-11 items-center gap-2 border ps-1.5 pe-4 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-offset-2 ring-offset-shop-bg"
        >
          <NuxtImg
            v-if="note.image"
            :src="note.image.url"
            :alt="altOf(note.image.alt)"
            :width="note.image.width"
            :height="note.image.height"
            loading="lazy"
            class="size-8 rounded-full object-cover"
          />
          <span v-else data-slot="note-initial" aria-hidden="true" class="bg-shop-soft text-shop-ink grid size-8 place-items-center rounded-full text-xs">{{ initialOf(note.name) }}</span>
          <span>{{ nameOf(note.name) }}</span>
        </NuxtLink>
      </li>
    </ul>
  </section>
</template>
