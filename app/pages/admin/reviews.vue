<script setup lang="ts">
definePageMeta({ layout: 'admin', middleware: ['admin-only'] })
const { t } = useI18n()
useSeoMeta({ title: () => t('admin.reviews') })
</script>

<template>
  <div>
    <h1 class="text-2xl font-semibold">{{ t('admin.reviews') }}</h1>
    <div class="mt-4 flex gap-2">
      <Button size="sm">Verify</Button>
      <Button size="sm" variant="destructive">Reject</Button>
    </div>
  </div>
</template>
