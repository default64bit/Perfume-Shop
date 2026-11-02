<script setup lang="ts">
import { ROLL_MS } from "~~/shared/utils/cart-motion";
import { useCartMotionStore } from "~/stores/cart-motion";

// The cart counter badge (shop-page spec "Cart counter" and "Add-to-cart motion"): hidden at zero,
// scales in on the first bottle, and changes by a vertical roll (the old number slides up and out
// while the new one rises in). Under reduced motion it changes instantly and shows a brief colour
// ring. Absolutely positioned by its host, so it never shifts the layout.
defineProps<{ text: string; visible: boolean; compact?: boolean }>();
const motion = useCartMotionStore();
</script>

<template>
  <Transition name="cart-badge">
    <span
      v-if="visible"
      data-slot="cart-badge"
      :data-ring="motion.ringAt ? 'true' : undefined"
      class="bg-shop-inverse text-shop-inverse-ink rounded-shop-pill absolute grid place-items-center overflow-hidden px-1 font-medium data-ring:ring-shop-ring data-ring:ring-2"
      :class="compact ? '-top-1.5 -end-2.5 min-w-4.5 text-[10px] leading-4.5' : '-top-1 -end-1 min-w-5 text-[11px] leading-5'"
      :style="{ '--roll-ms': `${ROLL_MS}ms` }"
    >
      <Transition name="cart-roll" mode="out-in">
        <span :key="text" class="block">{{ text }}</span>
      </Transition>
    </span>
  </Transition>
</template>

<style>
.cart-badge-enter-active { transition: transform 240ms cubic-bezier(0.34, 1.56, 0.64, 1), opacity 160ms ease-out; }
.cart-badge-enter-from { transform: scale(0); opacity: 0; }
.cart-roll-enter-active, .cart-roll-leave-active { transition: transform var(--roll-ms, 260ms) ease-in-out, opacity var(--roll-ms, 260ms) ease-in-out; }
.cart-roll-leave-to { transform: translateY(-100%); opacity: 0; }
.cart-roll-enter-from { transform: translateY(100%); opacity: 0; }
@media (prefers-reduced-motion: reduce) {
  .cart-badge-enter-active, .cart-roll-enter-active, .cart-roll-leave-active { transition: none; }
}
</style>
