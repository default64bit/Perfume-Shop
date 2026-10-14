<script setup lang="ts">
const route = useRoute()
const category = computed(() => String(route.params.category))

await navigateTo({
  path: '/shop',
  query: {
    ...route.query,
    category: category.value === 'brands' ? undefined : category.value,
  },
}, { replace: true })
</script>

<template>
  <div />
</template>
