<script setup lang="ts">
definePageMeta({ layout: 'admin', middleware: ['admin-only'] })
const code = ref('')
const reduction = ref(10000)
const message = ref('')

async function createCode() {
  try {
    await $fetch('/api/v1/admin/discounts', {
      method: 'POST',
      body: { code: code.value, reduction: reduction.value },
    })
    message.value = 'Created'
  } catch {
    message.value = 'Denied or failed'
  }
}
</script>

<template>
  <div class="max-w-md space-y-4">
    <h1 class="text-2xl font-semibold">Discount codes</h1>
    <Input v-model="code" placeholder="CODE" />
    <Input v-model.number="reduction" type="number" />
    <Button @click="createCode">Create</Button>
    <p class="text-sm text-muted-foreground">{{ message }}</p>
  </div>
</template>
