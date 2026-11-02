<script setup lang="ts">
import { useMediaQuery } from "@vueuse/core";
import { AMOUNT_ROLL_MS, rollValue } from "~~/shared/utils/checkout-motion";

// A money amount that rolls from its old value to the new one (checkout "Pop + roll": about 600 ms,
// ease-out). Under reduced motion it changes at once. The caller's `format` draws each step; the final
// value is always the real one, so text read after the roll is exact.
const props = defineProps<{ value: number; format: (amount: number) => string }>();
const reduced = useMediaQuery("(prefers-reduced-motion: reduce)");
const shown = ref(props.value);
let frame = 0;

watch(
  () => props.value,
  (to, from) => {
    cancelAnimationFrame(frame);
    if (reduced.value || typeof requestAnimationFrame === "undefined") {
      shown.value = to;
      return;
    }
    const start = performance.now();
    const step = (now: number) => {
      const t = (now - start) / AMOUNT_ROLL_MS;
      shown.value = t >= 1 ? to : rollValue(from, to, t);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  },
);
onBeforeUnmount(() => cancelAnimationFrame(frame));
</script>

<template>
  <span data-slot="animated-amount" :data-value="value">{{ format(shown) }}</span>
</template>
