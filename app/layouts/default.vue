<script setup lang="ts">
const { localeProperties } = useI18n()
const { loggedIn } = useUserSession()
const { lines } = useCart()
const loginOpen = useState('login-open', () => false)

useHead({
  htmlAttrs: {
    lang: () => localeProperties.value.language?.split('-')[0] ?? 'fa',
    dir: () => (localeProperties.value.dir === 'rtl' ? 'rtl' : 'ltr'),
  },
})

const cartCount = computed(() => lines.value.reduce((sum, line) => sum + line.quantity, 0))
</script>

<template>
  <div class="theme-shop flex min-h-dvh flex-col bg-background text-foreground">
    <ShopHeader
      :signed-in="loggedIn"
      :cart-count="cartCount"
      @login="loginOpen = true"
    />
    <main class="flex-1 pb-20 md:pb-0">
      <slot />
    </main>
    <ShopFooter />
    <ShopMobileNav :signed-in="loggedIn" />
    <ShopSignInDialog v-model:open="loginOpen" />
    <Toaster position="top-center" rich-colors />
  </div>
</template>
