<script setup lang="ts">
// Dashed frame so the price specimens read as prototype chrome, not as a landing section.
defineProps<{ state: string }>();
const { labels } = useOfferLocale();
</script>

<template>
  <div data-prototype="price-contexts" class="border-shop-line mx-4 mt-8 rounded-shop-card border border-dashed p-4 md:mx-6">
    <p class="text-shop-muted text-xs">{{ labels.contexts }}</p>
    <p data-prototype-state class="text-shop-ink mt-1 text-xs font-medium">{{ state }}</p>
    <div class="mt-4 grid gap-6 md:grid-cols-3">
      <div>
        <p class="text-shop-muted mb-2 text-xs font-medium">{{ labels.shop }}</p>
        <slot name="shop" />
      </div>
      <div>
        <p class="text-shop-muted mb-2 text-xs font-medium">{{ labels.fromCard }}</p>
        <slot name="from" />
      </div>
      <div>
        <p class="text-shop-muted mb-2 text-xs font-medium">{{ labels.unavailableCard }}</p>
        <slot name="unavailable" />
      </div>
      <div>
        <p class="text-shop-muted mb-2 text-xs font-medium">{{ labels.cart }}</p>
        <slot name="cart" />
      </div>
      <div>
        <p class="text-shop-muted mb-2 text-xs font-medium">{{ labels.checkout }}</p>
        <slot name="checkout" />
      </div>
      <div>
        <p class="text-shop-muted mb-2 text-xs font-medium">{{ labels.order }}</p>
        <slot name="order" />
      </div>
    </div>
  </div>
</template>
