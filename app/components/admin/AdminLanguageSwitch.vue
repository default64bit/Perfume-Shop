<script setup lang="ts">
import { Check } from 'lucide-vue-next'

const { locale, locales, t } = useI18n()
const switchLocalePath = useSwitchLocalePath()
const open = ref(false)

const options = computed(() =>
  (locales.value as Array<{ code: string, name?: string }>).map((loc) => ({
    code: loc.code,
    label: loc.code.toUpperCase(),
  })),
)

const selected = computed(
  () => options.value.find((option) => option.code === locale.value) ?? options.value[0],
)

async function pick(code: string) {
  if (code === locale.value) return
  open.value = false
  await navigateTo(switchLocalePath(code as 'fa' | 'en'))
}
</script>

<template>
  <Popover v-model:open="open">
    <PopoverTrigger as-child>
      <Button
        type="button"
        variant="outline"
        size="xs"
        class="h-8 gap-1.5 border-border/50 px-2 shadow-none"
        :aria-label="t('locale.label')"
      >
        {{ selected?.label }}
      </Button>
    </PopoverTrigger>
    <PopoverContent align="end" class="w-28 p-1">
      <div class="flex flex-col gap-0.5">
        <Button
          v-for="option in options"
          :key="option.code"
          type="button"
          variant="ghost"
          size="sm"
          class="w-full justify-start gap-2 px-2"
          :disabled="locale === option.code"
          @click="pick(option.code)"
        >
          <span>{{ option.label }}</span>
          <Check
            v-if="locale === option.code"
            aria-hidden="true"
            class="ms-auto size-4"
          />
        </Button>
      </div>
    </PopoverContent>
  </Popover>
</template>
