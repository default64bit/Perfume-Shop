<script setup lang="ts">
/** Figma Note chip 39:22 — links to note filter */
const localePath = useLocalePath()

const props = defineProps<{
  label: string
  noteKey: string
  selected?: boolean
}>()

const to = computed(() => localePath(`/shop?note=${encodeURIComponent(props.noteKey)}`))
</script>

<template>
  <Button
    as-child
    size="sm"
    :variant="selected ? 'default' : 'outline'"
    class="rounded-full"
  >
    <NuxtLink :to="to">
      <span
        class="me-1.5 inline-flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-semibold"
        :class="selected ? 'bg-primary-foreground/15' : 'bg-muted'"
      >
        {{ label.slice(0, 1).toUpperCase() }}
      </span>
      {{ label }}
    </NuxtLink>
  </Button>
</template>
