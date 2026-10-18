<script setup lang="ts">
// Placeholder Dashboard so the gate has a page to protect; the layout ticket replaces it.
const { t } = useI18n();
useHead({ title: () => t("admin.dashboard.title") });
</script>

<template>
  <main class="p-6">
    <h1 class="text-2xl font-semibold">{{ t("admin.dashboard.title") }}</h1>
  </main>
</template>
