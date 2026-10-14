<script setup lang="ts">
const { t, locale, localeProperties } = useI18n()
const localePath = useLocalePath()

useHead({
  htmlAttrs: {
    lang: () => localeProperties.value.language?.split('-')[0] ?? 'fa',
    dir: () => (localeProperties.value.dir === 'rtl' ? 'rtl' : 'ltr'),
  },
})

const links = computed(() => [
  { to: localePath('/admin'), label: t('admin.title') },
  { to: localePath('/admin/perfumes'), label: t('admin.perfumes') },
  { to: localePath('/admin/orders'), label: t('admin.orders') },
  { to: localePath('/admin/reviews'), label: t('admin.reviews') },
  { to: localePath('/admin/discounts'), label: 'Discounts' },
  { to: localePath('/admin/users'), label: t('admin.users') },
  { to: localePath('/admin/roles'), label: t('admin.roles') },
])
</script>

<template>
  <div class="flex min-h-dvh flex-col bg-background md:flex-row">
    <aside class="border-b border-border md:w-56 md:border-b-0 md:border-e">
      <div class="flex items-center justify-between p-4">
        <p class="font-semibold">{{ t('admin.title') }}</p>
        <select
          class="h-8 rounded-md border border-border bg-card px-2 text-xs"
          :value="locale"
          @change="locale = ($event.target as HTMLSelectElement).value"
        >
          <option value="fa">FA</option>
          <option value="en">EN</option>
        </select>
      </div>
      <nav class="flex gap-1 overflow-x-auto px-2 pb-3 md:flex-col md:overflow-visible">
        <NuxtLink
          v-for="link in links"
          :key="link.to"
          :to="link.to"
          class="whitespace-nowrap rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          {{ link.label }}
        </NuxtLink>
      </nav>
    </aside>
    <main class="flex-1 p-4 md:p-8">
      <slot />
    </main>
    <Toaster position="top-center" />
  </div>
</template>
