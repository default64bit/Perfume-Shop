<script setup lang="ts">
// The fixed landing page (landing spec): hero, search, Popular, Why us, Notes, FAQ. The feed is
// prefetched on the server so every section that comes from it is in the shared-cached HTML.
// Sections arrive ticket by ticket; the ones not built yet are simply absent, never placeholders.
const landing = useLandingFeed();
const { locale } = useI18n();
const hero = computed(() => landing.section("hero"));
// A failed section renders nothing; Notes and FAQ also omit themselves when empty.
const notes = computed(() => {
  const section = landing.section("notes");
  return section.status === "ok"
    ? section.data[locale.value === "en" ? "en" : "fa"]
    : [];
});
// The Women tab comes with the feed; null (a failed section) makes the section fetch it itself.
const popularInitial = computed(() => {
  const section = landing.section("popular");
  return section.status === "ok" ? section.data : null;
});
const faqEntries = computed(() => {
  const section = landing.section("faq");
  return section.status === "ok" ? section.data.entries : [];
});
// Throwaway Offers prototype (branch prototype/offers-section). Dev server only; not a landing section.
const showOffersPrototype = import.meta.dev;
</script>

<template>
  <div data-page="landing">
    <!-- Above the fold: rendered and hydrated with the page. Its headline is the page's h1. -->
    <LandingHero
      :slides="hero.status === 'ok' ? hero.data.slides : []"
      :status="hero.status"
      @retry="landing.retry()"
    />
    <!-- PROTOTYPE: Offers variants between the hero and search. Remove with the branch. -->
    <OffersPrototype v-if="showOffersPrototype" />
    <!-- Below the fold: server-rendered, hydrated when scrolled into view. -->
    <!-- A real GET form, so it works before hydration; it hydrates as soon as it is visible. -->
    <LazyLandingSearch hydrate-on-visible />
    <!-- Hydrated with the page, not lazily: Reka's generated tab ids differ between server and a lazily
         hydrated client, which breaks aria-labelledby between tabs and panels. -->
    <LandingPopular :initial="popularInitial" />
    <LazyLandingWhyUs hydrate-on-visible />
    <LazyLandingNotes hydrate-on-visible :notes="notes" />
    <LazyLandingFaq hydrate-on-visible :entries="faqEntries" />
  </div>
</template>
