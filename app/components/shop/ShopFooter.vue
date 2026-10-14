<script setup lang="ts">
const { t } = useI18n()
const localePath = useLocalePath()

const social = [
  { key: 'instagram', href: 'https://instagram.com' },
  { key: 'telegram', href: 'https://t.me' },
]
</script>

<template>
  <footer class="mt-auto border-t border-border bg-muted/40">
    <div class="mx-auto grid max-w-6xl gap-8 px-4 py-12 md:grid-cols-3 md:px-6">
      <div class="space-y-3">
        <p class="text-lg font-semibold">{{ t('brand') }}</p>
        <p class="text-sm text-muted-foreground">{{ t('footer.tagline') }}</p>
      </div>
      <div class="space-y-3">
        <h2 class="text-sm font-medium">{{ t('footer.contact') }}</h2>
        <p class="text-sm text-muted-foreground">{{ t('footer.contactDetails') }}</p>
        <NuxtLink :to="localePath('/about')" class="text-sm text-foreground underline-offset-4 hover:underline">
          {{ t('footer.about') }}
        </NuxtLink>
      </div>
      <div class="space-y-3">
        <h2 class="text-sm font-medium">{{ t('footer.social') }}</h2>
        <ul class="flex flex-wrap gap-3">
          <li v-for="item in social" :key="item.key">
            <a
              :href="item.href"
              target="_blank"
              rel="noopener noreferrer"
              class="text-sm text-muted-foreground hover:text-foreground"
            >
              {{ t(`footer.${item.key}`) }}
            </a>
          </li>
        </ul>
      </div>
    </div>
  </footer>
</template>
