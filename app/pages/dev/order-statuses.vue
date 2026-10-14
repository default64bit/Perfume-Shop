<script setup lang="ts">
definePageMeta({ layout: false })
const states = [
  'pending_payment',
  'paid',
  'processing',
  'shipped',
  'delivered',
  'payment_failed',
  'cancelled',
  'refunded',
]
</script>

<template>
  <div class="space-y-4 bg-background p-8 text-foreground">
    <h1 class="text-xl font-semibold">Order status variants</h1>
    <div class="grid gap-3 md:grid-cols-2">
      <OrderCard
        v-for="state in states"
        :key="state"
        :id="`order-${state}`"
        :state="state"
        payment-ref="REF-DEMO"
        total-label="1,200,000 Toman"
      />
    </div>
  </div>
</template>
