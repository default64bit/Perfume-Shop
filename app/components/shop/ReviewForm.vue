<script setup lang="ts">
/** Figma Review form 150:361 */
const { t } = useI18n()

const ranking = defineModel<number>('ranking', { default: 5 })
const text = defineModel<string>('text', { default: '' })

const emit = defineEmits<{ submit: [], login: [] }>()

defineProps<{
  requiresLogin?: boolean
  waiting?: boolean
}>()
</script>

<template>
  <form class="space-y-4 rounded-lg border border-border bg-card p-4" @submit.prevent="requiresLogin ? emit('login') : emit('submit')">
    <p v-if="waiting" class="text-sm text-muted-foreground">Waiting for verification</p>
    <div class="flex gap-1" role="radiogroup" :aria-label="t('product.addToCart')">
      <button
        v-for="n in 5"
        :key="n"
        type="button"
        class="text-xl"
        :class="n <= ranking ? 'text-foreground' : 'text-border'"
        @click="ranking = n"
      >
        ★
      </button>
    </div>
    <textarea
      v-model="text"
      maxlength="1000"
      rows="4"
      class="w-full rounded-md border border-input bg-card px-3 py-2 text-sm"
      required
    />
    <Button type="submit" size="sm">
      {{ requiresLogin ? t('nav.login') : 'Submit review' }}
    </Button>
  </form>
</template>
