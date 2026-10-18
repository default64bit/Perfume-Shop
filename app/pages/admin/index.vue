<script setup lang="ts">
// Placeholder Dashboard: no fake metrics. Features add their own pages and menu entries.
const { t } = useI18n();
useHead({ title: () => t("admin.dashboard.title") });
</script>

<template>
  <AdminPageHeader :title="t('admin.dashboard.title')">
    <p class="text-muted-foreground text-sm">{{ t("admin.dashboard.empty") }}</p>
  </AdminPageHeader>
</template>
