<script setup lang="ts">
import { DrawerTrigger, type DrawerTriggerProps } from 'reka-ui'

const props = defineProps<DrawerTriggerProps>()
</script>

<template>
  <DrawerTrigger v-bind="props">
    <slot />
  </DrawerTrigger>
</template>
