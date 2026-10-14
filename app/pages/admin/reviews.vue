<script setup lang="ts">
import type { DataTableColumn } from '@/components/ui/data-table'

definePageMeta({ layout: 'admin', middleware: ['admin-only'] })
const { t } = useI18n()
useSeoMeta({ title: () => t('admin.reviews') })

type ReviewRow = {
  id: string
  perfume: string
  ranking: number
  status: string
}

const rows = ref<ReviewRow[]>([])

const columns = computed<DataTableColumn<ReviewRow>[]>(() => [
  { id: 'perfume', header: t('admin.perfumes'), accessorKey: 'perfume' },
  { id: 'ranking', header: 'Ranking', accessorKey: 'ranking' },
  { id: 'status', header: 'Status', accessorKey: 'status' },
  { id: 'actions', header: t('admin.actions') },
])
</script>

<template>
  <div class="space-y-6">
    <h1 class="text-2xl font-semibold tracking-tight">{{ t('admin.reviews') }}</h1>
    <DataTable :columns="columns" :data="rows">
      <template #actions>
        <div class="flex gap-2">
          <Button size="sm">Verify</Button>
          <Button size="sm" variant="destructive">Reject</Button>
        </div>
      </template>
      <template #empty>
        <DataTableEmpty :title="t('admin.tableEmpty')" :description="t('admin.tableEmptyBody')" />
      </template>
    </DataTable>
  </div>
</template>
