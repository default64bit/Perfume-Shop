<script setup lang="ts">
/** Figma Search field 61:2 */
import { Search } from 'lucide-vue-next'

const model = defineModel<string>({ default: '' })
defineProps<{ placeholder?: string }>()
</script>

<template>
  <div class="relative w-full">
    <Search class="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
    <Input
      v-model="model"
      type="search"
      :placeholder="placeholder"
      class="rounded-full ps-9"
    />
  </div>
</template>
