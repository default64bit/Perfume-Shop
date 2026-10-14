<script setup lang="ts">
import type { DataTableColumn } from '@/components/ui/data-table'

definePageMeta({ layout: 'admin', middleware: ['admin-only'] })
const { t } = useI18n()
useSeoMeta({ title: () => t('admin.orders') })

type OrderRow = {
  id: string
  status: string
  total: string
}

const filter = ref('')
const rows = ref<OrderRow[]>([])

const filtered = computed(() => {
  const q = filter.value.trim().toLowerCase()
  if (!q) return rows.value
  return rows.value.filter(
    (row) => row.id.toLowerCase().includes(q) || row.status.toLowerCase().includes(q),
  )
})

const columns = computed<DataTableColumn<OrderRow>[]>(() => [
  { id: 'id', header: 'ID', accessorKey: 'id' },
  { id: 'status', header: 'Status', accessorKey: 'status' },
  { id: 'total', header: 'Total', accessorKey: 'total' },
])
</script>

<template>
  <div class="space-y-6">
    <h1 class="text-2xl font-semibold tracking-tight">{{ t('admin.orders') }}</h1>
    <Input
      v-model="filter"
      class="max-w-sm"
      :placeholder="t('admin.filterOrders')"
    />
    <DataTable :columns="columns" :data="filtered">
      <template #empty>
        <DataTableEmpty :title="t('admin.tableEmpty')" :description="t('admin.tableEmptyBody')" />
      </template>
    </DataTable>
  </div>
</template>
