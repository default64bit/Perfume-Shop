<script setup lang="ts">
import { Moon, Sun } from 'lucide-vue-next'

const colorMode = useColorMode()
const { t } = useI18n()

const isDark = computed({
  get: () => colorMode.value === 'dark',
  set: (dark: boolean) => {
    colorMode.preference = dark ? 'dark' : 'light'
  },
})
</script>

<template>
  <div class="inline-flex items-center gap-1" :aria-label="t('admin.appearance')">
    <Sun class="size-3.5 text-muted-foreground" aria-hidden="true" />
    <Switch
      :checked="isDark"
      :aria-label="t('admin.appearance')"
      @update:checked="isDark = $event"
    />
    <Moon class="size-3.5 text-muted-foreground" aria-hidden="true" />
  </div>
</template>
