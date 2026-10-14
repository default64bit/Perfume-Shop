<script setup lang="ts">
/** Figma Header set 33:62 / 33:15 family */
import { ShoppingBag, User } from 'lucide-vue-next'

const { t, locale } = useI18n()
const localePath = useLocalePath()

defineProps<{
  signedIn?: boolean
  cartCount?: number
}>()

const emit = defineEmits<{
  search: [query: string]
  login: []
}>()

const query = ref('')
const cartOpen = ref(false)

function onSearch() {
  emit('search', query.value.trim())
}

const categories = computed(() => [
  { key: 'women', to: localePath('/shop/women') },
  { key: 'men', to: localePath('/shop/men') },
  { key: 'cold', to: localePath('/shop/cold') },
  { key: 'warm', to: localePath('/shop/warm') },
  { key: 'brands', to: localePath('/shop/brands') },
  { key: 'popular', to: localePath('/shop/popular') },
])
</script>

<template>
  <header class="sticky top-0 z-40 border-b border-border bg-background/95 backdrop-blur">
    <div class="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4 md:h-20 md:px-6">
      <NuxtLink :to="localePath('/')" class="shrink-0 text-lg font-semibold tracking-tight text-foreground md:text-xl">
        {{ t('brand') }}
      </NuxtLink>

      <nav class="ms-auto hidden items-center gap-5 md:flex" aria-label="Primary">
        <NuxtLink
          v-for="cat in categories"
          :key="cat.key"
          :to="cat.to"
          class="text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          {{ t(`categories.${cat.key}`) }}
        </NuxtLink>
      </nav>

      <form class="ms-auto w-full max-w-xs flex-1 md:ms-4" @submit.prevent="onSearch">
        <SearchField v-model="query" :placeholder="t('search.placeholder')" />
      </form>

      <div class="relative">
        <button
          type="button"
          class="relative inline-flex h-11 w-11 items-center justify-center rounded-full hover:bg-muted"
          :aria-label="t('nav.cart')"
          @click="cartOpen = !cartOpen"
        >
          <ShoppingBag class="h-5 w-5" />
          <span
            v-if="cartCount"
            class="absolute -end-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[10px] text-primary-foreground"
          >
            {{ cartCount }}
          </span>
        </button>
        <CartDropdown v-model:open="cartOpen" />
      </div>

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

      <select
        class="hidden h-9 rounded-full border border-border bg-card px-2 text-xs md:block"
        :value="locale"
        :aria-label="t('locale.label')"
        @change="locale = ($event.target as HTMLSelectElement).value"
      >
        <option value="fa">FA</option>
        <option value="en">EN</option>
      </select>
    </div>
  </header>
</template>
