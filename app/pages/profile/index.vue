<script setup lang="ts">
definePageMeta({ middleware: ['auth'] })
const { t } = useI18n()
const localePath = useLocalePath()

useSeoMeta({ title: () => t('nav.profile') })

const sections = computed(() => [
  { key: 'account', to: localePath('/profile') },
  { key: 'addresses', to: localePath('/profile/addresses') },
  { key: 'wallet', to: localePath('/profile/wallet') },
  { key: 'orders', to: localePath('/profile/orders') },
  { key: 'favorites', to: localePath('/profile/favorites') },
])
</script>

<template>
  <div class="mx-auto grid max-w-6xl gap-8 px-4 py-8 md:grid-cols-[220px_1fr] md:px-6">
    <nav aria-label="Profile" class="space-y-1">
      <NuxtLink
        v-for="section in sections"
        :key="section.key"
        :to="section.to"
        class="block rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        {{ t(`profile.${section.key}`) }}
      </NuxtLink>
    </nav>
    <section>
      <h1 class="text-2xl font-semibold">{{ t('profile.account') }}</h1>
      <p class="mt-2 text-sm text-muted-foreground">Profile requires an authenticated session.</p>
    </section>
  </div>
</template>
