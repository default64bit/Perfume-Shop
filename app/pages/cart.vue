<script setup lang="ts">
const { t } = useI18n()
const localePath = useLocalePath()
const loginOpen = ref(false)

useSeoMeta({ title: () => t('cart.title') })

const { lines, hydrated } = useCart()

function checkout() {
  // Guest checkout gate — open sign-in for now
  loginOpen.value = true
}
</script>

<template>
  <div class="mx-auto max-w-3xl px-4 py-8 md:px-6">
    <h1 class="text-2xl font-semibold">{{ t('cart.title') }}</h1>

    <EmptyState
      v-if="hydrated && lines.length === 0"
      class="mt-10"
      :title="t('cart.emptyTitle')"
      :description="t('cart.emptyDescription')"
    >
      <template #action>
        <Button as-child>
          <NuxtLink :to="localePath('/shop')">{{ t('nav.shop') }}</NuxtLink>
        </Button>
      </template>
    </EmptyState>

    <ul v-else class="mt-8 space-y-4">
      <li
        v-for="line in lines"
        :key="`${line.perfumeId}-${line.bottleSizeMl}`"
        class="flex items-center justify-between rounded-lg border border-border bg-card p-4"
      >
        <div>
          <p class="font-medium">{{ line.name }}</p>
          <p class="text-sm text-muted-foreground">{{ line.bottleSizeMl }} ml</p>
        </div>
        <p class="text-sm">× {{ line.quantity }}</p>
      </li>
    </ul>

    <div v-if="lines.length" class="mt-8">
      <Button class="w-full sm:w-auto" @click="checkout">{{ t('cart.checkout') }}</Button>
    </div>

    <SignInDialog v-model:open="loginOpen" />
  </div>
</template>
