<script setup lang="ts">
import { Table2 } from 'lucide-vue-next'

defineProps<{
  title: string
  description: string
}>()
</script>

<template>
  <div class="flex min-h-72 flex-col items-center justify-center gap-2 px-6 py-16 text-center">
    <div class="mb-2 flex size-10 items-center justify-center rounded-lg bg-muted text-muted-foreground">
      <slot name="icon">
        <Table2 class="size-4" />
      </slot>
    </div>
    <p class="text-sm font-medium">
      {{ title }}
    </p>
    <p class="max-w-sm text-balance text-sm text-muted-foreground">
      {{ description }}
    </p>
    <div v-if="$slots.default" class="mt-3">
      <slot />
    </div>
  </div>
</template>
