<script setup lang="ts">
/** Figma Order status 127:276 */
const props = defineProps<{ state: string }>()

const variant = computed(() => {
  switch (props.state) {
    case 'paid':
    case 'delivered':
      return 'success' as const
    case 'payment_failed':
    case 'cancelled':
      return 'destructive' as const
    case 'refunded':
      return 'warning' as const
    case 'processing':
    case 'shipped':
      return 'info' as const
    default:
      return 'secondary' as const
  }
})
</script>

<template>
  <Badge :variant="variant">{{ state }}</Badge>
</template>
