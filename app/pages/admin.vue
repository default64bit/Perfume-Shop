<script setup lang="ts">
// Parent of every admin page: one route middleware covers `/admin` and `/en/admin` and all children
// (it never tests the path string). The admin layout and chrome arrive with the admin-layout ticket.
definePageMeta({ middleware: "admin", layout: false });
</script>

<template>
  <NuxtPage />
</template>
