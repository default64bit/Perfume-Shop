<script setup lang="ts">
definePageMeta({ middleware: ['auth'] })
const { t } = useI18n()
useSeoMeta({ title: () => t('profile.orders') })
const orders = ref<{ id: string, state: string, paymentRef?: string }[]>([])
</script>

<template>
  <div class="mx-auto max-w-3xl px-4 py-8 md:px-6">
    <h1 class="text-2xl font-semibold">{{ t('profile.orders') }}</h1>
    <EmptyState
      v-if="orders.length === 0"
      class="mt-8"
      :title="t('profile.emptyOrders')"
    />
    <ul v-else class="mt-8 space-y-3">
      <li v-for="order in orders" :key="order.id">
        <OrderCard :id="order.id" :state="order.state" :payment-ref="order.paymentRef" />
      </li>
    </ul>
  </div>
</template>
