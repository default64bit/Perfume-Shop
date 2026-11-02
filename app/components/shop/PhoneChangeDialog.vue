<script setup lang="ts">
// The phone-change dialog (profile spec "Edit profile identity"): a centered dialog at `lg` and up,
// a bottom drawer below, on `ResponsiveDialog`. Step one takes the new number (the account's own
// number is refused as soon as it is typed; an admin is told their Telegram subscription stays off
// until verified again); step two takes the code with the sign-in dialog's resend, expiry, wrong-code
// and too-many-attempts states. A number that belongs to another account is only reported after the
// right code. Closing, with Esc or the button, discards the local state; the number changes on the
// server only once a correct code is verified.
import { toLocaleDigits } from "~~/shared/utils/locale-digits";

const props = defineProps<{ currentPhone: string }>();
const open = defineModel<boolean>("open", { required: true });

const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const session = useAuthSession();
const isAdmin = computed(() => session.user.value?.isAdmin === true);
const flow = usePhoneChange(open, toRef(props, "currentPhone"));

const otpField = ref<{ focus: () => void } | null>(null);
const FORM_ID = "phone-change-form";

const heading = computed(() => {
  switch (flow.step.value) {
    case "code":
      return { title: t("profile.account.phoneChange.codeTitle"), description: t("auth.signIn.code.sentTo", { phone: flow.phoneForDisplay.value }) };
    case "expired":
    case "attempts":
      return { title: t(`auth.signIn.${flow.step.value}.title`), description: t(`auth.signIn.${flow.step.value}.body`) };
    case "in_use":
      return { title: t("profile.account.phoneChange.inUse.title"), description: t("profile.account.phoneChange.inUse.body") };
    default:
      return { title: t("profile.account.phoneChange.title"), description: t("profile.account.phoneChange.description") };
  }
});

const phoneError = computed(() => {
  if (flow.rateLimitedNow.value || flow.error.value === "rate_limited") {
    return t("auth.signIn.phone.rateLimited", { minutes: toLocaleDigits(String(flow.rateLimitedMinutes.value), digits.value) });
  }
  if (flow.isCurrent.value) return t("profile.account.phoneChange.current");
  if (flow.phoneInvalid.value || flow.error.value === "invalid") return t("auth.signIn.phone.invalid");
  return undefined;
});
const transportError = computed(() => {
  if (flow.error.value === "sms_unavailable") return t("auth.signIn.errors.sms");
  if (flow.error.value === "network") return t("auth.signIn.errors.network");
  if (flow.error.value === "generic") return t("auth.signIn.errors.generic");
  return null;
});

async function onSubmit() {
  if (flow.step.value === "code") {
    if ((await flow.verifyCode()) !== "failed") open.value = false;
  } else if (flow.step.value === "phone" && (await flow.sendCode()) === "unauthenticated") {
    open.value = false;
  }
}
async function onResend() {
  if ((await flow.resend()) === "unauthenticated") open.value = false;
}
async function onNewCode() {
  if ((await flow.sendNewCode()) === "unauthenticated") open.value = false;
}

// Focus follows the step: the phone field first (the dialog does it), then the code boxes.
watch(
  () => flow.step.value,
  (step) => {
    if (step === "code") nextTick(() => otpField.value?.focus());
    if (step === "phone") nextTick(() => document.querySelector<HTMLInputElement>('[data-slot="responsive-dialog-body"] input[name="phone"]')?.focus());
  },
);
function reload() {
  if (import.meta.client) window.location.reload();
}
</script>

<template>
  <ResponsiveDialog v-model:open="open" data-slot="phone-change" :title="heading.title" :description="heading.description" :close-label="t('profile.account.phoneChange.close')">
    <form :id="FORM_ID" data-slot="phone-change-form" class="flex flex-col gap-4" :aria-busy="flow.busy.value || undefined" novalidate @submit.prevent="onSubmit">
      <!-- Step one: the new number -->
      <template v-if="flow.step.value === 'phone'">
        <p v-if="isAdmin" data-slot="telegram-notice" class="bg-shop-soft text-shop-ink rounded-shop-card px-4 py-3 text-[13px] leading-snug">
          {{ t("profile.account.phoneChange.telegramNotice") }}
        </p>
        <TextField
          :model-value="flow.phoneDisplay.value"
          name="phone"
          type="tel"
          numeric
          inputmode="tel"
          autocomplete="tel-national"
          :label="t('profile.account.phoneChange.label')"
          :placeholder="t('auth.signIn.phone.placeholder')"
          :error="phoneError"
          :readonly="flow.busy.value"
          @update:model-value="flow.setPhoneInput($event)"
          @blur="flow.phoneTouched.value = true"
        />
        <p v-if="transportError" class="text-shop-destructive text-sm" role="alert">{{ transportError }}</p>
        <button v-if="flow.error.value === 'generic'" type="button" class="text-shop-ink text-start text-sm underline" data-slot="reload" @click="reload()">{{ t("auth.signIn.errors.reload") }}</button>
      </template>

      <!-- Step two: the code -->
      <template v-else-if="flow.step.value === 'code'">
        <OtpField ref="otpField" v-model="flow.code.value" :label="t('auth.signIn.code.label')" :invalid="flow.error.value === 'incorrect'" :readonly="flow.busy.value" :locale="digits" />
        <p v-if="flow.resentSameCode.value" class="text-shop-muted text-center text-xs" role="status" data-slot="resent-notice">{{ t("auth.signIn.code.resentSame") }}</p>
        <p v-if="flow.testCodeFilled.value" class="text-shop-muted text-center text-xs" data-slot="test-mode-notice">{{ t("auth.signIn.code.testMode") }}</p>
        <p v-if="flow.error.value === 'incorrect'" class="text-shop-destructive text-center text-sm" role="alert" aria-live="polite" data-slot="wrong-code">{{ t("auth.signIn.code.wrong") }}</p>
        <p v-if="transportError" class="text-shop-destructive text-center text-sm" role="alert">{{ transportError }}</p>
        <button v-if="flow.error.value === 'generic'" type="button" class="text-shop-ink text-sm underline" data-slot="reload" @click="reload()">{{ t("auth.signIn.errors.reload") }}</button>
        <p class="text-shop-muted text-center text-xs" data-slot="other-devices-note">{{ t("profile.account.phoneChange.otherDevices") }}</p>
        <div class="flex flex-col items-center gap-1 text-sm">
          <button
            type="button"
            data-slot="phone-change-resend"
            class="text-shop-muted enabled:hover:text-shop-ink focus-visible:ring-shop-ring rounded px-2 py-1 outline-none focus-visible:ring-2 disabled:cursor-not-allowed"
            :disabled="flow.resendSeconds.value > 0 || flow.busy.value"
            @click="onResend()"
          >
            {{ flow.resendSeconds.value > 0 ? t("auth.signIn.code.resendIn", { seconds: toLocaleDigits(String(flow.resendSeconds.value), digits) }) : t("auth.signIn.code.resend") }}
          </button>
          <button type="button" data-slot="phone-change-different" class="text-shop-muted hover:text-shop-ink focus-visible:ring-shop-ring rounded px-2 py-1 outline-none focus-visible:ring-2" @click="flow.changeNumber()">
            {{ t("auth.signIn.code.useDifferent") }}
          </button>
        </div>
      </template>

      <!-- Expired, too many attempts, and the number belongs to another account -->
      <template v-else>
        <div data-slot="phone-change-state" :data-state="flow.step.value" class="flex flex-col gap-1 text-center" role="alert">
          <h3 class="text-shop-ink text-base font-semibold">{{ heading.title }}</h3>
          <p class="text-shop-muted text-sm">{{ heading.description }}</p>
        </div>
        <p v-if="transportError" class="text-shop-destructive text-center text-sm" role="alert">{{ transportError }}</p>
        <ShopButton v-if="flow.step.value !== 'in_use'" type="button" data-slot="phone-change-new-code" class="h-11.5 w-full" :loading="flow.busy.value" @click="onNewCode()">
          {{ t(`auth.signIn.${flow.step.value}.cta`) }}
        </ShopButton>
        <ShopButton v-else type="button" data-slot="phone-change-different" class="h-11.5 w-full" @click="flow.changeNumber()">
          {{ t("auth.signIn.code.useDifferent") }}
        </ShopButton>
        <button v-if="flow.step.value !== 'in_use'" type="button" data-slot="phone-change-different" class="text-shop-muted hover:text-shop-ink text-sm" @click="flow.changeNumber()">
          {{ t("auth.signIn.code.useDifferent") }}
        </button>
      </template>
    </form>

    <template v-if="flow.step.value === 'phone' || flow.step.value === 'code'" #footer>
      <ShopButton
        v-if="flow.step.value === 'phone'"
        type="submit"
        :form="FORM_ID"
        data-slot="phone-change-send"
        class="h-11.5 w-full"
        :loading="flow.busy.value"
        :disabled="!flow.canSend.value"
      >
        {{ t("profile.account.phoneChange.send") }}
      </ShopButton>
      <ShopButton v-else type="submit" :form="FORM_ID" data-slot="phone-change-verify" class="h-11.5 w-full" :loading="flow.busy.value" :disabled="flow.code.value.length !== 5">
        {{ t("profile.account.phoneChange.verify") }}
      </ShopButton>
    </template>
  </ResponsiveDialog>
</template>
