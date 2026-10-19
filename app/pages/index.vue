<script setup lang="ts">
// The fixed landing page (landing spec): hero, search, Popular, Why us, Notes, FAQ. The feed is
// prefetched on the server so every section that comes from it is in the shared-cached HTML.
// Sections arrive ticket by ticket; the ones not built yet are simply absent, never placeholders.
const { t } = useI18n();
useLandingFeed();
</script>

<template>
  <div data-page="landing">
    <h1 class="sr-only">{{ t("home.placeholderHeading") }}</h1>
    <!-- Below the fold: server-rendered, hydrated when scrolled into view. -->
    <LazyLandingWhyUs hydrate-on-visible />
  </div>
</template>
