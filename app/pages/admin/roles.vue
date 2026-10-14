<script setup lang="ts">
definePageMeta({ layout: 'admin', middleware: ['admin-only'] })
const { t } = useI18n()
useSeoMeta({ title: () => t('admin.roles') })

const { data } = await useFetch('/api/v1/admin/roles')
</script>

<template>
  <div>
    <h1 class="text-2xl font-semibold">{{ t('admin.roles') }}</h1>
    <p class="mt-2 text-sm text-muted-foreground">Super role cannot be deleted or reduced.</p>
    <ul class="mt-6 space-y-3">
      <li
        v-for="role in data?.roles ?? []"
        :key="role.id"
        class="rounded-md border border-border p-3 text-sm"
      >
        <p class="font-medium">{{ role.name }} <Badge v-if="role.isSuper" variant="secondary">super</Badge></p>
        <p class="mt-1 text-muted-foreground">{{ role.permissionKeys.join(', ') }}</p>
      </li>
    </ul>
  </div>
</template>
