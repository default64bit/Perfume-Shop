<script setup lang="ts">
/** Figma Sign-in dialog 44:106 — OTP rules: 2 min expiry, 10 attempts, 30s resend */
type Step = 'phone' | 'code' | 'wrong' | 'expired' | 'tooMany'

const open = defineModel<boolean>('open', { default: false })
const { t } = useI18n()

const step = ref<Step>('phone')
const phone = ref('')
const code = ref('')
const autofill = ref('')
const busy = ref(false)
const errorMessage = ref('')

watch(open, (v) => {
  if (v) {
    step.value = 'phone'
    code.value = ''
    autofill.value = ''
    errorMessage.value = ''
  }
})

async function sendCode() {
  busy.value = true
  errorMessage.value = ''
  try {
    const res = await $fetch<{ ok: boolean, code?: string }>('/api/v1/auth/otp/request', {
      method: 'POST',
      body: { phone: phone.value },
    })
    if (res.code) {
      autofill.value = res.code
      code.value = res.code
    }
    step.value = 'code'
  } catch (error: unknown) {
    const err = error as { statusCode?: number }
    if (err.statusCode === 429) errorMessage.value = 'Wait 30 seconds'
    else errorMessage.value = 'Could not send code'
  } finally {
    busy.value = false
  }
}

async function verify() {
  busy.value = true
  errorMessage.value = ''
  try {
    await $fetch('/api/v1/auth/otp/verify', {
      method: 'POST',
      body: { phone: phone.value, code: code.value },
    })
    open.value = false
    await refreshNuxtData()
    if (import.meta.client) {
      window.location.reload()
    }
  } catch (error: unknown) {
    const err = error as { statusCode?: number, data?: { data?: { reason?: string }, reason?: string }, statusMessage?: string }
    const reason = err.data?.data?.reason || err.data?.reason || err.statusMessage
    if (reason === 'expired' || err.statusCode === 410) step.value = 'expired'
    else if (reason === 'too_many' || err.statusCode === 429) step.value = 'tooMany'
    else step.value = 'wrong'
  } finally {
    busy.value = false
  }
}

function onPrimary() {
  if (step.value === 'phone') return sendCode()
  if (step.value === 'expired' || step.value === 'tooMany') return sendCode()
  return verify()
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>
          {{ step === 'phone' ? t('auth.phoneTitle') : t('auth.codeTitle') }}
        </DialogTitle>
        <DialogDescription>
          <template v-if="step === 'phone'">{{ t('auth.phoneBody') }}</template>
          <template v-else-if="step === 'wrong'">{{ t('auth.wrong') }}</template>
          <template v-else-if="step === 'expired'">{{ t('auth.expired') }}</template>
          <template v-else-if="step === 'tooMany'">{{ t('auth.tooMany') }}</template>
          <template v-else>{{ t('auth.codeBody') }}</template>
        </DialogDescription>
      </DialogHeader>

      <form class="space-y-4" @submit.prevent="onPrimary">
        <div v-if="step === 'phone'" class="space-y-2">
          <Label for="phone">{{ t('auth.phoneLabel') }}</Label>
          <Input id="phone" v-model="phone" type="tel" autocomplete="tel" required />
        </div>
        <div v-else class="space-y-2">
          <Label for="otp">OTP</Label>
          <Input id="otp" v-model="code" inputmode="numeric" maxlength="6" required />
          <p v-if="autofill" class="text-xs text-muted-foreground">Test mode filled: {{ autofill }}</p>
        </div>
        <p v-if="errorMessage" class="text-sm text-destructive">{{ errorMessage }}</p>
        <Button type="submit" class="w-full" :disabled="busy">
          <template v-if="step === 'phone'">{{ t('auth.sendCode') }}</template>
          <template v-else-if="step === 'expired' || step === 'tooMany'">{{ t('auth.sendCode') }}</template>
          <template v-else>{{ t('auth.verify') }}</template>
        </Button>
      </form>
    </DialogContent>
  </Dialog>
</template>
