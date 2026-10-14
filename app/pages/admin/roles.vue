<script setup lang="ts">
import type { DataTableColumn } from '@/components/ui/data-table'

definePageMeta({ layout: 'admin', middleware: ['admin-only'] })
const { t } = useI18n()
useSeoMeta({ title: () => t('admin.roles') })

type RoleRow = {
  id: string
  name: string
  isSuper?: boolean
  permissionKeys: string[]
}

const { data } = await useFetch('/api/v1/admin/roles')

const rows = computed<RoleRow[]>(() => (data.value?.roles ?? []) as RoleRow[])

const columns = computed<DataTableColumn<RoleRow>[]>(() => [
  { id: 'name', header: t('admin.name') },
  { id: 'permissions', header: t('admin.permissions') },
])
</script>

<template>
  <div class="space-y-6">
    <div>
      <h1 class="text-2xl font-semibold tracking-tight">{{ t('admin.roles') }}</h1>
      <p class="mt-2 text-sm text-muted-foreground">Super role cannot be deleted or reduced.</p>
    </div>
    <DataTable :columns="columns" :data="rows">
      <template #name="{ row }">
        <span class="font-medium">{{ row.name }}</span>
        <Badge v-if="row.isSuper" class="ms-2" variant="secondary">super</Badge>
      </template>
      <template #permissions="{ row }">
        <span class="text-muted-foreground">{{ row.permissionKeys.join(', ') }}</span>
      </template>
      <template #empty>
        <DataTableEmpty :title="t('admin.tableEmpty')" :description="t('admin.tableEmptyBody')" />
      </template>
    </DataTable>
  </div>
</template>
