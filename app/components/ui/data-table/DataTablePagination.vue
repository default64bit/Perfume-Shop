<script setup lang="ts">
import { ChevronLeft, ChevronRight } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'

const page = defineModel<number>('page', { required: true })

const props = defineProps<{
  total: number
  pageSize: number
}>()

const { t } = useI18n()

const pageCount = computed(() => Math.max(1, Math.ceil(props.total / props.pageSize)))

function prev() {
  page.value = Math.max(1, page.value - 1)
}

function next() {
  page.value = Math.min(pageCount.value, page.value + 1)
}
</script>

<template>
  <div
    v-if="total > pageSize"
    class="mt-3 flex items-center justify-end gap-2"
  >
    <p class="text-sm text-muted-foreground">
      {{ page }} / {{ pageCount }}
    </p>
    <Button
      type="button"
      variant="outline"
      size="icon-sm"
      :disabled="page <= 1"
      :aria-label="t('admin.paginationPrevious')"
      @click="prev"
    >
      <ChevronLeft class="rtl:rotate-180" />
    </Button>
    <Button
      type="button"
      variant="outline"
      size="icon-sm"
      :disabled="page >= pageCount"
      :aria-label="t('admin.paginationNext')"
      @click="next"
    >
      <ChevronRight class="rtl:rotate-180" />
    </Button>
  </div>
</template>
