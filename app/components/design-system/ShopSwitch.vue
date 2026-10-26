<script setup lang="ts">
import { Switch } from "~/components/ui/switch";

// Storefront switch (Figma `Availability switch` 150:372): a 40 x 26 track, `soft` with a border when
// off and the inverse fill when on, on the shared switch primitive (keyboard and ARIA unchanged). The
// thumb is resized to the track; its dark-mode colors stay the primitive's.
const model = defineModel<boolean>({ default: false });
</script>

<template>
  <Switch
    v-model="model"
    class="data-[state=unchecked]:bg-shop-soft data-[state=unchecked]:border-shop-line data-[state=checked]:bg-shop-inverse focus-visible:ring-shop-ring ring-offset-shop-bg h-6.5 w-10 shrink-0 border px-0.5 shadow-none focus-visible:ring-2 focus-visible:ring-offset-2 [&_[data-slot=switch-thumb]]:bg-shop-surface [&_[data-slot=switch-thumb]]:size-4.5"
  />
</template>
