<script setup lang="ts">
definePageMeta({ layout: 'admin', middleware: ['admin-only'] })
const { t } = useI18n()
useSeoMeta({ title: () => t('admin.title') })
</script>

<template>
  <div class="space-y-2">
    <h1 class="text-2xl font-semibold tracking-tight">{{ t('admin.title') }}</h1>
    <p class="text-sm text-muted-foreground">
      {{ t('admin.dashboardBody') }}
    </p>
  </div>
</template>
