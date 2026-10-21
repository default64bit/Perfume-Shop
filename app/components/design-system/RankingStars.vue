<script setup lang="ts">
import { IconStar, IconStarFilled } from "@tabler/icons-vue";

// Five-star ranking (Figma `Ranking` 74:68, `Average stars`): 16 px stars, filled ones in `ink`, empty
// ones in `muted`. `value` may be fractional (an average): each star is filled in proportion, from the
// inline-start. The group is one image for assistive technology, named by `label`.
const props = defineProps<{ value: number; label: string }>();
const fills = computed(() => Array.from({ length: 5 }, (_, index) => Math.round(Math.min(Math.max(props.value - index, 0), 1) * 100)));
</script>

<template>
  <span role="img" :aria-label="label" class="inline-flex items-center gap-0.75">
    <span v-for="(fill, index) in fills" :key="index" class="relative inline-block size-4 shrink-0">
      <IconStar aria-hidden="true" class="text-shop-muted size-4" :stroke-width="1.5" />
      <span data-slot="star-fill" class="absolute inset-y-0 start-0 overflow-hidden" :style="{ width: `${fill}%` }">
        <IconStarFilled aria-hidden="true" class="text-shop-ink size-4 max-w-none shrink-0" />
      </span>
    </span>
  </span>
</template>
