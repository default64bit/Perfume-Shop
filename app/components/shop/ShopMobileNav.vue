<script setup lang="ts">
/** Figma Mobile nav 102:393 */
import { Home, ShoppingBag, Store, User } from 'lucide-vue-next'

const { t } = useI18n()
const localePath = useLocalePath()
const route = useRoute()

defineProps<{ signedIn?: boolean }>()

const items = computed(() => [
  { key: 'home', to: localePath('/'), icon: Home },
  { key: 'shop', to: localePath('/shop'), icon: Store },
  { key: 'cart', to: localePath('/cart'), icon: ShoppingBag },
  { key: 'profile', to: localePath('/profile'), icon: User },
])

function isActive(path: string) {
  return route.path === path || route.path.startsWith(`${path}/`)
}
</script>

<template>
  <nav
    class="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 backdrop-blur md:hidden"
    aria-label="Mobile"
  >
    <ul class="mx-auto flex max-w-lg items-stretch justify-around px-2 py-2">
      <li v-for="item in items" :key="item.key">
        <NuxtLink
          :to="item.to"
          class="flex min-w-16 flex-col items-center gap-1 rounded-md px-2 py-1 text-[11px]"
          :class="isActive(item.to) ? 'text-foreground' : 'text-muted-foreground'"
        >
          <component :is="item.icon" class="h-5 w-5" />
          <span>{{ t(`nav.${item.key}`) }}</span>
        </NuxtLink>
      </li>
    </ul>
  </nav>
</template>
