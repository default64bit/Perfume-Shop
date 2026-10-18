<script setup lang="ts">
// Parent of every admin page: one route middleware covers `/admin` and `/en/admin` and all children
// (it never tests the path string).
definePageMeta({ middleware: "admin", layout: "admin" });
</script>

<template>
  <NuxtPage />
</template>
