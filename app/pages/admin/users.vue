<script setup lang="ts">
definePageMeta({ layout: 'admin', middleware: ['admin-only'] })
const { t } = useI18n()
useSeoMeta({ title: () => t('admin.users') })

const phone = ref('')
const kind = ref<'NORMAL' | 'ADMIN'>('NORMAL')
const { data, refresh } = await useFetch('/api/v1/admin/users')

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
    <h1 class="text-2xl font-semibold">{{ t('admin.users') }}</h1>
    <div class="flex flex-wrap gap-2">
      <Input v-model="phone" placeholder="Phone" class="max-w-xs" />
      <select v-model="kind" class="h-11 rounded-md border border-input bg-card px-3 text-sm">
        <option value="NORMAL">Normal</option>
        <option value="ADMIN">Admin</option>
      </select>
      <Button size="sm" @click="create">Create user</Button>
    </div>
    <ul class="space-y-2 text-sm">
      <li v-for="user in data?.users ?? []" :key="user.id" class="rounded-md border border-border p-3">
        {{ user.phone }} · {{ user.kind }}
        <Badge v-if="user.isDefaultAdmin" class="ms-2" variant="secondary">default</Badge>
      </li>
    </ul>
  </div>
</template>
