<script setup lang="ts">
const { t, locale } = useI18n()
useSeoMeta({ title: 'Checkout' })

const givenName = ref('')
const familyName = ref('')
const phone = ref('')
const telephone = ref('')
const giftWrap = ref(false)
const discountCode = ref('')
const selectedAddressId = ref<string | null>(null)
const addresses = ref<{ id: string, line: string }[]>([])
const paying = ref(false)

async function pay() {
  if (!givenName.value || !familyName.value || !phone.value || !selectedAddressId.value) return
  paying.value = true
  // Redirect messaging localized — card data never collected here
  await navigateTo('/api/v1/payments/callback?Status=OK&Authority=DEV-CHECKOUT', { external: true }).catch(() => {})
  paying.value = false
}
</script>

<template>
  <div class="mx-auto max-w-xl space-y-6 px-4 py-8 md:px-6" :dir="locale === 'fa' ? 'rtl' : 'ltr'">
    <h1 class="text-2xl font-semibold">Checkout</h1>

    <div class="space-y-2">
      <Label>Given name</Label>
      <Input v-model="givenName" required />
    </div>
    <div class="space-y-2">
      <Label>Family name</Label>
      <Input v-model="familyName" required />
    </div>
    <div class="space-y-2">
      <Label>Phone</Label>
      <Input v-model="phone" required />
    </div>
    <div class="space-y-2">
      <Label>Telephone (optional)</Label>
      <Input v-model="telephone" />
    </div>

    <div class="space-y-2">
      <Label>Discount code</Label>
      <Input v-model="discountCode" />
    </div>

    <label class="flex items-center gap-2 text-sm">
      <Checkbox :checked="giftWrap" @update:checked="(v) => giftWrap = v === true" />
      Gift wrap
    </label>

    <div class="space-y-2">
      <p class="text-sm font-medium">Address</p>
      <button
        v-for="address in addresses"
        :key="address.id"
        type="button"
        class="flex w-full items-center justify-between rounded-md border border-border px-3 py-2 text-start text-sm"
        :class="selectedAddressId === address.id ? 'border-primary bg-muted' : 'bg-card'"
        @click="selectedAddressId = address.id"
      >
        {{ address.line }}
      </button>
      <EmptyState v-if="addresses.length === 0" :title="t('profile.emptyAddresses')" />
    </div>

    <p v-if="paying" class="text-sm text-muted-foreground">{{ t('payment.redirecting') }}</p>
    <Button class="w-full" :disabled="paying" @click="pay">
      {{ t('payment.redirecting') }}
    </Button>
  </div>
</template>
