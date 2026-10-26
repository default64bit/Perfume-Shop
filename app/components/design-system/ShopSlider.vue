<script setup lang="ts">
import { SliderRange, SliderRoot, SliderThumb, SliderTrack } from "reka-ui";

// Storefront two-knob range slider (Figma `Price range` 150:355): a 4 px `soft` track, an inverse fill
// and 16 px ring knobs, on Reka UI's slider so keyboard (arrows, Page keys, Home/End) and ARIA come
// from the primitive. `dir` mirrors it: the low value sits at the inline-start. Each knob takes an
// accessible name and a spoken value (`aria-valuetext`) from the caller.
const model = defineModel<number[]>({ required: true });
defineProps<{ min: number; max: number; step: number; dir: "ltr" | "rtl"; labels: [string, string]; valueTexts: [string, string] }>();
</script>

<template>
  <SliderRoot v-model="model" :min="min" :max="max" :step="step" :dir="dir" :min-steps-between-thumbs="0" class="relative flex h-4 w-full touch-none items-center select-none">
    <SliderTrack class="bg-shop-soft relative h-1 grow overflow-hidden rounded-full">
      <SliderRange class="bg-shop-inverse absolute h-full" />
    </SliderTrack>
    <SliderThumb
      v-for="(label, index) in labels"
      :key="index"
      :aria-label="label"
      :aria-valuetext="valueTexts[index]"
      :data-slot="index === 0 ? 'shop-slider-low' : 'shop-slider-high'"
      class="bg-shop-surface border-shop-inverse focus-visible:ring-shop-ring ring-offset-shop-bg relative block size-4 cursor-grab rounded-full border-2 outline-none after:absolute after:-inset-2 after:content-[''] focus-visible:ring-2 focus-visible:ring-offset-2 active:cursor-grabbing"
    />
  </SliderRoot>
</template>
