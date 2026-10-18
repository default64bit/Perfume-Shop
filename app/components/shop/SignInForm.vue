<script setup lang="ts">
import OtpField from "~/components/design-system/OtpField.vue";
import ShopButton from "~/components/design-system/ShopButton.vue";

// The phone and code steps of sign-in, shared by the global dialog and the `/sign-in` card.
// Every state is presented inline; toasts are only for success and sign-out.
const { t, locale } = useI18n();
const dialog = useSignInDialog();
const flow = useSignInFlow();
const digitLocale = computed(() => (locale.value === "en" ? "en" : "fa"));

// The host owns the heading slot (the dialog title or the page h1). The code step replaces the
// generic "Sign in" heading with its own title and sub-text, so they are reported, not repeated here.
const emit = defineEmits<{ heading: [heading: { title: string; description: string }] }>();
const heading = computed(() =>
  flow.step.value === "code"
    ? { title: t("auth.signIn.code.title"), description: t("auth.signIn.code.sentTo", { phone: flow.phoneForDisplay.value }) }
    : { title: t("auth.signIn.title"), description: t("auth.signIn.description") },
);
watch(heading, (value) => emit("heading", value), { immediate: true });

const phoneInputEl = ref<HTMLInputElement | null>(null);
const otpField = ref<{ focus: () => void } | null>(null);

const contextKey = computed(() => dialog.intent.value?.kind ?? null);
const phoneError = computed(() => {
  if (flow.rateLimitedNow.value || flow.error.value === "rate_limited") {
    return t("auth.signIn.phone.rateLimited", { minutes: toLocaleDigits(String(flow.rateLimitedMinutes.value), digitLocale.value) });
  }
  if (flow.phoneInvalid.value || flow.phoneEmptyAfterTouch.value || flow.error.value === "invalid_phone") {
    return t("auth.signIn.phone.invalid");
  }
  return null;
});
const transportError = computed(() => {
  if (flow.error.value === "sms_unavailable") return t("auth.signIn.errors.sms");
  if (flow.error.value === "network") return t("auth.signIn.errors.network");
  if (flow.error.value === "generic") return t("auth.signIn.errors.generic");
  return null;
});

function reload() {
  if (import.meta.client) window.location.reload();
}

function onPhoneInput(event: Event) {
  const input = event.target as HTMLInputElement;
  flow.setPhoneInput(input.value);
  // Re-render what was typed in the locale's digits.
  nextTick(() => {
    input.value = flow.phoneDisplay.value;
  });
}

onMounted(() => {
  flow.restore();
  nextTick(() => (flow.step.value === "code" ? otpField.value?.focus() : phoneInputEl.value?.focus()));
});

watch(
  () => flow.step.value,
  (step) => nextTick(() => (step === "code" ? otpField.value?.focus() : step === "phone" ? phoneInputEl.value?.focus() : undefined)),
);
// A wrong code clears the boxes: put focus back on the first one.
watch(
  () => flow.error.value,
  (error) => {
    if (error === "incorrect") nextTick(() => otpField.value?.focus());
  },
);
</script>

<template>
  <form class="flex flex-col gap-4" :aria-busy="flow.busy.value" novalidate @submit.prevent="flow.step.value === 'code' ? flow.verifyCode() : flow.sendCode()">
    <!-- Phone step -->
    <template v-if="flow.step.value === 'phone'">
      <p v-if="contextKey" class="text-shop-muted text-sm" data-slot="intent-context">{{ t(`auth.signIn.context.${contextKey}`) }}</p>
      <div class="flex flex-col gap-2">
        <label for="signin-phone" class="text-shop-ink text-sm font-medium">{{ t("auth.signIn.phone.label") }}</label>
        <input
          id="signin-phone"
          ref="phoneInputEl"
          :value="flow.phoneDisplay.value"
          type="tel"
          inputmode="tel"
          autocomplete="tel-national"
          dir="ltr"
          :placeholder="t('auth.signIn.phone.placeholder')"
          :readonly="flow.busy.value"
          :aria-invalid="phoneError ? 'true' : undefined"
          :aria-describedby="phoneError ? 'signin-phone-error' : undefined"
          class="bg-shop-soft border-shop-line text-shop-ink rounded-shop-card focus-visible:ring-shop-ring h-13 w-full border px-4 text-start text-base outline-none focus-visible:ring-2 aria-invalid:border-shop-destructive"
          @input="onPhoneInput"
          @blur="flow.phoneTouched.value = true"
        />
        <p v-if="phoneError" id="signin-phone-error" class="text-shop-destructive text-sm" role="alert">{{ phoneError }}</p>
      </div>
      <p v-if="transportError" class="text-shop-destructive text-sm" role="alert">{{ transportError }}</p>
      <button v-if="flow.error.value === 'generic'" type="button" class="text-shop-ink text-sm underline" data-slot="reload" @click="reload()">{{ t("auth.signIn.errors.reload") }}</button>
      <ShopButton type="submit" class="h-11.5 w-full" :loading="flow.busy.value" :disabled="flow.rateLimitedNow.value">
        {{ t("auth.signIn.phone.continue") }}
      </ShopButton>
    </template>

    <!-- Code step -->
    <template v-else-if="flow.step.value === 'code'">
      <OtpField
        ref="otpField"
        v-model="flow.code.value"
        :label="t('auth.signIn.code.label')"
        :invalid="flow.error.value === 'incorrect'"
        :readonly="flow.busy.value"
        :locale="digitLocale"
      />
      <p v-if="flow.resentSameCode.value" class="text-shop-muted text-center text-xs" role="status" data-slot="resent-notice">{{ t("auth.signIn.code.resentSame") }}</p>
      <p v-if="flow.testCodeFilled.value" class="text-shop-muted text-center text-xs" data-slot="test-mode-notice">{{ t("auth.signIn.code.testMode") }}</p>
      <p v-if="flow.error.value === 'incorrect'" class="text-shop-destructive text-center text-sm" role="alert" aria-live="polite">{{ t("auth.signIn.code.wrong") }}</p>
      <p v-if="transportError" class="text-shop-destructive text-center text-sm" role="alert">{{ transportError }}</p>
      <button v-if="flow.error.value === 'generic'" type="button" class="text-shop-ink text-sm underline" data-slot="reload" @click="reload()">{{ t("auth.signIn.errors.reload") }}</button>
      <ShopButton type="submit" class="h-11.5 w-full" :loading="flow.busy.value" :disabled="flow.code.value.length !== 5">
        {{ t("auth.signIn.code.continue") }}
      </ShopButton>
      <div class="flex flex-col items-center gap-1 text-sm">
        <button
          type="button"
          class="text-shop-muted enabled:hover:text-shop-ink focus-visible:ring-shop-ring rounded px-2 py-1 outline-none focus-visible:ring-2 disabled:cursor-not-allowed"
          :disabled="flow.resendSeconds.value > 0 || flow.busy.value"
          @click="flow.resend()"
        >
          {{
            flow.resendSeconds.value > 0
              ? t("auth.signIn.code.resendIn", { seconds: toLocaleDigits(String(flow.resendSeconds.value), digitLocale) })
              : t("auth.signIn.code.resend")
          }}
        </button>
        <button type="button" class="text-shop-muted hover:text-shop-ink focus-visible:ring-shop-ring rounded px-2 py-1 outline-none focus-visible:ring-2" @click="flow.changeNumber()">
          {{ t("auth.signIn.code.useDifferent") }}
        </button>
      </div>
    </template>

    <!-- Expired and too-many-attempts states -->
    <template v-else>
      <div class="flex flex-col gap-1 text-center" role="alert">
        <h3 class="text-shop-ink text-base font-semibold">{{ t(`auth.signIn.${flow.step.value}.title`) }}</h3>
        <p class="text-shop-muted text-sm">{{ t(`auth.signIn.${flow.step.value}.body`) }}</p>
      </div>
      <p v-if="transportError" class="text-shop-destructive text-center text-sm" role="alert">{{ transportError }}</p>
      <ShopButton type="button" class="h-11.5 w-full" :loading="flow.busy.value" @click="flow.sendNewCode()">
        {{ t(`auth.signIn.${flow.step.value}.cta`) }}
      </ShopButton>
      <button type="button" class="text-shop-muted hover:text-shop-ink text-sm" @click="flow.changeNumber()">
        {{ t("auth.signIn.code.useDifferent") }}
      </button>
    </template>
  </form>
</template>
