<script setup lang="ts">
definePageMeta({ layout: 'admin', middleware: ['admin-only'] })
const { t } = useI18n()
useSeoMeta({ title: () => t('admin.perfumes') })

const rows = ref([
  { id: '1', name: 'Memory One', unavailable: false },
  { id: '2', name: 'Memory Two', unavailable: true },
])

async function toggle(row: { id: string, unavailable: boolean }) {
  await $fetch(`/api/v1/admin/perfumes/${row.id}/availability`, {
    method: 'PATCH',
    body: { unavailable: !row.unavailable },
  }).catch(() => null)
  row.unavailable = !row.unavailable
}
</script>

<template>
  <div class="space-y-6">
    <h1 class="text-2xl font-semibold">{{ t('admin.perfumes') }}</h1>
    <div class="overflow-x-auto rounded-md border border-border">
      <table class="w-full text-sm">
        <thead class="bg-muted text-start">
          <tr>
            <th class="px-3 py-2 font-medium">Name</th>
            <th class="px-3 py-2 font-medium">{{ t('product.unavailable') }}</th>
            <th class="px-3 py-2 font-medium">Actions</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row.id" class="border-t border-border">
            <td class="px-3 py-2">{{ row.name }}</td>
            <td class="px-3 py-2">
              <Switch :checked="row.unavailable" @update:checked="toggle(row)" />
            </td>
            <td class="px-3 py-2">
              <Button size="sm" variant="outline" @click="toggle(row)">Toggle</Button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
