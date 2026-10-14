<script setup lang="ts">
const { t } = useI18n()

useSeoMeta({
  title: () => t('about.title'),
  description: () => t('about.body'),
})
</script>

<template>
  <article class="mx-auto max-w-3xl px-4 py-12 md:px-6 md:py-16">
    <h1 class="text-3xl font-semibold tracking-tight">{{ t('about.title') }}</h1>
    <p class="mt-6 text-base leading-relaxed text-muted-foreground">{{ t('about.body') }}</p>
  </article>
</template>
