<script setup lang="ts">
const { t } = useI18n()
const localePath = useLocalePath()

const shopLinks = computed(() => [
  { key: 'women', to: localePath('/shop/women') },
  { key: 'men', to: localePath('/shop/men') },
  { key: 'popular', to: localePath('/shop/popular') },
  { key: 'brands', to: localePath('/shop/brands') },
])

const visitLinks = computed(() => [
  { key: 'notes', to: `${localePath('/')}#notes` },
  { key: 'faq', to: `${localePath('/')}#faq` },
  { key: 'about', to: localePath('/about') },
])

const accountLinks = computed(() => [
  { key: 'login', to: localePath('/profile') },
  { key: 'orders', to: localePath('/profile/orders') },
  { key: 'wallet', to: localePath('/profile/wallet') },
])

const social = [
  { key: 'instagram', href: 'https://instagram.com' },
  { key: 'telegram', href: 'https://t.me' },
]
</script>

<template>
  <footer class="mt-auto border-t border-border bg-muted/40">
    <div class="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:grid-cols-2 md:grid-cols-4 md:px-6">
      <div class="space-y-3">
        <p class="text-lg font-semibold">{{ t('brand') }}</p>
        <p class="text-sm text-muted-foreground">{{ t('footer.tagline') }}</p>
        <p class="text-sm text-muted-foreground">{{ t('footer.contactDetails') }}</p>
      </div>

      <div class="space-y-3">
        <h2 class="text-sm font-medium">{{ t('footer.shop') }}</h2>
        <ul class="space-y-2">
          <li v-for="link in shopLinks" :key="link.key">
            <NuxtLink :to="link.to" class="text-sm text-muted-foreground hover:text-foreground">
              {{ t(`categories.${link.key}`) }}
            </NuxtLink>
          </li>
        </ul>
      </div>

      <div class="space-y-3">
        <h2 class="text-sm font-medium">{{ t('footer.visit') }}</h2>
        <ul class="space-y-2">
          <li v-for="link in visitLinks" :key="link.key">
            <NuxtLink :to="link.to" class="text-sm text-muted-foreground hover:text-foreground">
              {{ t(`footer.${link.key === 'faq' ? 'faq' : link.key === 'notes' ? 'notes' : 'about'}`) }}
            </NuxtLink>
          </li>
        </ul>
      </div>

      <div class="space-y-3">
        <h2 class="text-sm font-medium">{{ t('footer.account') }}</h2>
        <ul class="space-y-2">
          <li v-for="link in accountLinks" :key="link.key">
            <NuxtLink :to="link.to" class="text-sm text-muted-foreground hover:text-foreground">
              {{ link.key === 'login' ? t('nav.login') : t(`profile.${link.key}`) }}
            </NuxtLink>
          </li>
        </ul>
        <div class="pt-2">
          <p class="mb-2 text-sm font-medium">{{ t('footer.social') }}</p>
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
    </div>
  </footer>
</template>
