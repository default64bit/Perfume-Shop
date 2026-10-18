<script setup lang="ts">
// Temporary landing placeholder: the router needs a route before Nuxt I18n can serve `/` and
// `/en`. The landing and storefront-shell efforts replace this page and add the real shell.
</script>

<template>
  <main class="flex min-h-dvh items-start justify-end gap-2 p-4">
    <LanguageSwitch />
    <AppearanceSwitch />
  </main>
</template>
