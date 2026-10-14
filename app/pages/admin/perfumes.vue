<script setup lang="ts">
import type { DataTableColumn } from '@/components/ui/data-table'

definePageMeta({ layout: 'admin', middleware: ['admin-only'] })
const { t } = useI18n()
useSeoMeta({ title: () => t('admin.perfumes') })

type PerfumeRow = {
  id: string
  name: string
  unavailable: boolean
}

const rows = ref<PerfumeRow[]>([
  { id: '1', name: 'Memory One', unavailable: false },
  { id: '2', name: 'Memory Two', unavailable: true },
])

const columns = computed<DataTableColumn<PerfumeRow>[]>(() => [
  { id: 'name', header: t('admin.name'), accessorKey: 'name' },
  { id: 'unavailable', header: t('product.unavailable') },
  { id: 'actions', header: t('admin.actions') },
])

async function toggle(row: PerfumeRow) {
  await $fetch(`/api/v1/admin/perfumes/${row.id}/availability`, {
    method: 'PATCH',
    body: { unavailable: !row.unavailable },
  }).catch(() => null)
  row.unavailable = !row.unavailable
}
</script>

<template>
  <div class="space-y-6">
    <h1 class="text-2xl font-semibold tracking-tight">{{ t('admin.perfumes') }}</h1>
    <DataTable :columns="columns" :data="rows">
      <template #unavailable="{ row }">
        <Switch :checked="row.unavailable" @update:checked="toggle(row)" />
      </template>
      <template #actions="{ row }">
        <Button size="sm" variant="outline" @click="toggle(row)">
          Toggle
        </Button>
      </template>
      <template #empty>
        <DataTableEmpty :title="t('admin.tableEmpty')" :description="t('admin.tableEmptyBody')" />
      </template>
    </DataTable>
  </div>
</template>
