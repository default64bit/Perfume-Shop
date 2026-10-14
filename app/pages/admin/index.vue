<script setup lang="ts">
definePageMeta({ layout: 'admin', middleware: ['admin-only'] })
const { t } = useI18n()
useSeoMeta({ title: () => t('admin.title') })
</script>

<template>
  <div>
    <h1 class="text-2xl font-semibold">{{ t('admin.title') }}</h1>
    <p class="mt-2 text-sm text-muted-foreground">
      Shared Figma tokens + shadcn-vue. Undesigned admin-only controls use stock shadcn-vue.
    </p>
  </div>
</template>
