<script setup lang="ts">
definePageMeta({ middleware: ['auth'] })
const { t } = useI18n()
useSeoMeta({ title: () => t('profile.wallet') })
const balance = ref(0)
const tx = ref<{ id: string, direction: string, amount: number }[]>([])
const charging = ref(false)

async function chargeWallet() {
  charging.value = true
  try {
    const payment = await $fetch<{ redirectUrl: string }>('/api/v1/payments/create', {
      method: 'POST',
      body: {
        amount: 100000,
        currencyUnit: 'TOMAN',
        kind: 'wallet',
        referenceId: `wallet-${Date.now()}`,
      },
    })
    await navigateTo(payment.redirectUrl, { external: true })
  } finally {
    charging.value = false
  }
}
</script>

<template>
  <div class="mx-auto max-w-3xl px-4 py-8 md:px-6">
    <h1 class="text-2xl font-semibold">{{ t('profile.wallet') }}</h1>
    <p class="mt-4 text-lg">{{ balance.toLocaleString() }} Toman</p>
    <Button class="mt-4" size="sm" :disabled="charging" @click="chargeWallet">
      {{ t('payment.redirecting') }}
    </Button>
    <EmptyState v-if="tx.length === 0" class="mt-8" :title="t('profile.emptyWallet')" />
  </div>
</template>
