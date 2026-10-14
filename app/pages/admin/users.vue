<script setup lang="ts">
import type { DataTableColumn } from '@/components/ui/data-table'

definePageMeta({ layout: 'admin', middleware: ['admin-only'] })
const { t } = useI18n()
useSeoMeta({ title: () => t('admin.users') })

type UserRow = {
  id: string
  phone: string
  kind: string
  isDefaultAdmin?: boolean
}

const phone = ref('')
const kind = ref<'NORMAL' | 'ADMIN'>('NORMAL')
const { data, refresh } = await useFetch('/api/v1/admin/users')

const rows = computed<UserRow[]>(() => (data.value?.users ?? []) as UserRow[])

const columns = computed<DataTableColumn<UserRow>[]>(() => [
  { id: 'phone', header: t('admin.phone'), accessorKey: 'phone' },
  { id: 'kind', header: t('admin.kind'), accessorKey: 'kind' },
  { id: 'flags', header: t('admin.actions') },
])

async function create() {
  await $fetch('/api/v1/admin/users', {
    method: 'POST',
    body: {
      phone: phone.value,
      kind: kind.value,
      roleIds: kind.value === 'ADMIN' ? ['role_super'] : [],
    },
  })
  phone.value = ''
  await refresh()
}
</script>

<template>
  <div class="space-y-6">
    <h1 class="text-2xl font-semibold tracking-tight">{{ t('admin.users') }}</h1>
    <div class="flex flex-wrap gap-2">
      <Input v-model="phone" placeholder="Phone" class="max-w-xs" />
      <Select v-model="kind">
        <SelectTrigger class="w-36">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="NORMAL">Normal</SelectItem>
          <SelectItem value="ADMIN">Admin</SelectItem>
        </SelectContent>
      </Select>
      <Button size="sm" @click="create">Create user</Button>
    </div>
    <DataTable :columns="columns" :data="rows">
      <template #flags="{ row }">
        <Badge v-if="row.isDefaultAdmin" variant="secondary">default</Badge>
      </template>
      <template #empty>
        <DataTableEmpty :title="t('admin.tableEmpty')" :description="t('admin.tableEmptyBody')" />
      </template>
    </DataTable>
  </div>
</template>
