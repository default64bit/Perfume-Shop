<script setup lang="ts">
// The fixed landing page (landing spec): hero, search, Popular, Why us, Notes, FAQ. The feed is
// prefetched on the server so every section that comes from it is in the shared-cached HTML.
// Sections arrive ticket by ticket; the ones not built yet are simply absent, never placeholders.
const landing = useLandingFeed();
const hero = computed(() => landing.section("hero"));
</script>

<template>
  <div data-page="landing">
    <!-- Above the fold: rendered and hydrated with the page. Its headline is the page's h1. -->
    <LandingHero :slides="hero.status === 'ok' ? hero.data.slides : []" :status="hero.status" @retry="landing.retry()" />
    <!-- Below the fold: server-rendered, hydrated when scrolled into view. -->
    <LazyLandingWhyUs hydrate-on-visible />
  </div>
</template>
