<script setup lang="ts">
import type { DataTableColumn } from '@/components/ui/data-table'

definePageMeta({ layout: 'admin', middleware: ['admin-only'] })
const { t } = useI18n()
useSeoMeta({ title: () => t('admin.discounts') })

type DiscountRow = {
  code: string
  reduction: number
}

const code = ref('')
const reduction = ref(10000)
const message = ref('')
const rows = ref<DiscountRow[]>([])

const columns = computed<DataTableColumn<DiscountRow>[]>(() => [
  { id: 'code', header: 'Code', accessorKey: 'code' },
  { id: 'reduction', header: 'Reduction', accessorKey: 'reduction' },
])

async function createCode() {
  try {
    await $fetch('/api/v1/admin/discounts', {
      method: 'POST',
      body: { code: code.value, reduction: reduction.value },
    })
    rows.value = [{ code: code.value, reduction: reduction.value }, ...rows.value]
    message.value = 'Created'
    code.value = ''
  }
  catch {
    message.value = 'Denied or failed'
  }
}
</script>

<template>
  <div class="space-y-6">
    <h1 class="text-2xl font-semibold tracking-tight">{{ t('admin.discounts') }}</h1>
    <div class="flex max-w-xl flex-wrap gap-2">
      <Input v-model="code" placeholder="CODE" class="max-w-xs" />
      <Input v-model.number="reduction" type="number" class="max-w-[8rem]" />
      <Button @click="createCode">Create</Button>
    </div>
    <p v-if="message" class="text-sm text-muted-foreground">{{ message }}</p>
    <DataTable :columns="columns" :data="rows">
      <template #empty>
        <DataTableEmpty :title="t('admin.tableEmpty')" :description="t('admin.tableEmptyBody')" />
      </template>
    </DataTable>
  </div>
</template>
