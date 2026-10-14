<script setup lang="ts">
/** Figma Header — pill nav Home/Shop/About/FAQ + cart + login */
import { useMediaQuery } from '@vueuse/core'
import { ShoppingBag, User } from 'lucide-vue-next'

const { t, locale, locales } = useI18n()
const localePath = useLocalePath()
const switchLocalePath = useSwitchLocalePath()
const route = useRoute()

defineProps<{
  signedIn?: boolean
  cartCount?: number
}>()

const emit = defineEmits<{
  login: []
}>()

const cartOpen = ref(false)
const isDesktop = useMediaQuery('(min-width: 768px)')

const pillLinks = computed(() => [
  { key: 'home', to: localePath('/'), match: 'exact' as const },
  { key: 'shop', to: localePath('/shop'), match: 'prefix' as const },
  { key: 'about', to: localePath('/about'), match: 'prefix' as const },
  { key: 'faq', to: `${localePath('/')}#faq`, match: 'hash' as const },
])

function isPillActive(link: { key: string, to: string, match: 'exact' | 'prefix' | 'hash' }) {
  const path = route.path.replace(/\/$/, '') || '/'
  const home = localePath('/').replace(/\/$/, '') || '/'
  if (link.match === 'hash') {
    return route.hash === '#faq'
  }
  if (link.match === 'exact') {
    return path === home && route.hash !== '#faq'
  }
  const target = link.to.replace(/\/$/, '')
  return path === target || path.startsWith(`${target}/`)
}

const localeModel = computed({
  get: () => locale.value,
  set: (code: string) => {
    navigateTo(switchLocalePath(code as 'fa' | 'en'))
  },
})

watch(isDesktop, () => {
  cartOpen.value = false
})
</script>

<template>
  <header class="sticky top-0 z-40 bg-background/90 backdrop-blur">
    <div class="relative mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 md:h-20 md:px-6">
      <NuxtLink
        :to="localePath('/')"
        class="relative z-10 flex shrink-0 items-center gap-2 text-lg font-semibold tracking-tight text-foreground"
      >
        <span class="flex h-8 w-8 items-center justify-center rounded-md bg-primary text-xs font-bold text-primary-foreground">
          A
        </span>
        <span class="hidden sm:inline">{{ t('brand') }}</span>
      </NuxtLink>

      <nav
        class="absolute left-1/2 top-1/2 hidden -translate-x-1/2 -translate-y-1/2 items-center gap-0.5 rounded-full border border-border bg-card px-1.5 py-1 shadow-sm md:flex"
        aria-label="Primary"
      >
        <NuxtLink
          v-for="link in pillLinks"
          :key="link.key"
          :to="link.to"
          class="rounded-full px-5 py-2 text-sm font-medium transition-colors"
          :class="
            isPillActive(link)
              ? 'bg-primary text-primary-foreground'
              : 'text-foreground hover:bg-muted/60'
          "
        >
          {{ t(`nav.${link.key}`) }}
        </NuxtLink>
      </nav>

      <div class="relative z-10 flex items-center gap-2">
        <ClientOnly>
          <!-- Desktop cart: Popover -->
          <Popover v-if="isDesktop" v-model:open="cartOpen">
            <PopoverTrigger as-child>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                class="relative rounded-full"
                :aria-label="t('nav.cart')"
              >
                <ShoppingBag class="h-5 w-5" />
                <span
                  v-if="cartCount"
                  class="absolute -end-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[10px] text-primary-foreground"
                >
                  {{ cartCount }}
                </span>
              </Button>
            </PopoverTrigger>
            <PopoverContent>
              <ShopCartPanelContent @close="cartOpen = false" />
            </PopoverContent>
          </Popover>

          <!-- Mobile cart: Drawer -->
          <Drawer v-else v-model:open="cartOpen">
            <DrawerTrigger as-child>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                class="relative rounded-full"
                :aria-label="t('nav.cart')"
              >
                <ShoppingBag class="h-5 w-5" />
                <span
                  v-if="cartCount"
                  class="absolute -end-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[10px] text-primary-foreground"
                >
                  {{ cartCount }}
                </span>
              </Button>
            </DrawerTrigger>
            <DrawerContent>
              <ShopCartPanelContent @close="cartOpen = false" />
            </DrawerContent>
          </Drawer>

          <template #fallback>
            <Button type="button" variant="ghost" size="icon" class="relative rounded-full" :aria-label="t('nav.cart')">
              <ShoppingBag class="h-5 w-5" />
            </Button>
          </template>
        </ClientOnly>

        <NuxtLink
          v-if="signedIn"
          :to="localePath('/profile')"
          class="inline-flex h-11 w-11 items-center justify-center rounded-full hover:bg-muted"
          :aria-label="t('nav.profile')"
        >
          <User class="h-5 w-5" />
        </NuxtLink>
        <Button v-else variant="default" size="sm" @click="emit('login')">
          {{ t('nav.login') }}
        </Button>

        <Select v-model="localeModel">
          <SelectTrigger class="w-[4.5rem]" :aria-label="t('locale.label')">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem
              v-for="loc in locales"
              :key="typeof loc === 'string' ? loc : loc.code"
              :value="typeof loc === 'string' ? loc : loc.code"
            >
              {{ typeof loc === 'string' ? loc.toUpperCase() : loc.code.toUpperCase() }}
            </SelectItem>
          </SelectContent>
        </Select>
      </div>
    </div>
  </header>
</template>
