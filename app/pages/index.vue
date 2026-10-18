<script setup lang="ts">
// STAND-IN for the landing effort: a minimal empty home page so the shell can be seen. It carries
// no content beyond the page heading, and the landing ticket replaces this file entirely.
const { t } = useI18n();
</script>

<template>
  <div data-placeholder="landing">
    <h1 class="sr-only">{{ t("home.placeholderHeading") }}</h1>
  </div>
</template>
