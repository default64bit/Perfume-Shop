<script setup lang="ts">
// The Add balance dialog (Figma `Profile / Add balance` 121:5212; wallet spec "The top-up lifecycle"):
// a centered dialog at `lg` and up, a bottom drawer below, on `ResponsiveDialog`. One Amount field
// (no preset chips) that live-formats the digits with thousands separators in the locale's digits
// (Persian in `fa`), checked against the limits `GET /me/wallet` reports, and Continue to payment,
// which starts the top-up on the server and navigates the browser to the bank's page. While it is
// working the field is read-only and the button shows its submitting state; the server's refusals
// (too many open top-ups, too many started, the gateway could not start) show inline. Closing
// discards the typed amount; nothing is created until Continue succeeds on the server.
import type { AmountError } from "~~/shared/utils/topup-amount";
import { formatAmountInput, parseAmount, validateAmount } from "~~/shared/utils/topup-amount";
import { formatToman } from "~~/shared/utils/mega-menu";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { TOPUP_OPEN_LIMIT } from "~~/shared/constants/payments";

const props = defineProps<{ limits: { minToman: number; maxToman: number } }>();
const open = defineModel<boolean>("open", { required: true });

const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const actions = useTopupActions();

/** `too_small` (an API or state code) as the `tooSmall` message key. */
const camel = (code: string) => code.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());

const FORM_ID = "wallet-topup-form";
const text = ref("");
const touched = ref(false);
const busy = ref(false);
const failure = ref<null | "open_limit" | "rate_limited" | "start_failed" | "network" | "failed">(null);
const retryMinutes = ref(1);
const serverError = ref<AmountError | null>(null);

const amount = computed(() => parseAmount(text.value));
const clientError = computed(() => validateAmount(amount.value, props.limits));
const shownError = computed(() => serverError.value ?? (touched.value ? clientError.value : undefined));
const amountMessage = computed(() => {
  const error = shownError.value;
  if (!error) return undefined;
  return t(`profile.wallet.topup.errors.${camel(error)}`, { min: formatToman(props.limits.minToman, digits.value), max: formatToman(props.limits.maxToman, digits.value) });
});
const helper = computed(() => t("profile.wallet.topup.helper", { min: formatToman(props.limits.minToman, digits.value), max: formatToman(props.limits.maxToman, digits.value) }));
const formMessage = computed(() => {
  switch (failure.value) {
    case "open_limit":
      return t("profile.wallet.topup.errors.openLimit", { count: toLocaleDigits(String(TOPUP_OPEN_LIMIT), digits.value) });
    case "rate_limited":
      return t("profile.wallet.topup.errors.rateLimited", { minutes: toLocaleDigits(String(retryMinutes.value), digits.value) });
    case null:
      return null;
    default:
      return t(`profile.wallet.topup.errors.${camel(failure.value)}`);
  }
});

// Live formatting: digits in either script become grouped digits in the locale's script, and the
// caret stays after the same digit.
async function onAmountInput(value: string) {
  const previous = text.value;
  const input = document.activeElement instanceof HTMLInputElement && document.activeElement.name === "amount" ? document.activeElement : null;
  const caret = input?.selectionStart ?? value.length;
  const formatted = formatAmountInput(value, caret, digits.value);
  serverError.value = null;
  failure.value = null;
  text.value = formatted.text;
  if (formatted.text === previous) {
    // Nothing changed in the model (a letter typed into an empty field, a separator retyped), so the
    // field would keep what was typed: hand it the raw text for one tick, then the formatted one.
    text.value = value;
    await nextTick();
    text.value = formatted.text;
  }
  if (input) {
    input.value = formatted.text;
    await nextTick();
    input.setSelectionRange(formatted.caret, formatted.caret);
  }
}

async function onSubmit() {
  if (busy.value) return;
  touched.value = true;
  failure.value = null;
  if (clientError.value || amount.value === null) return;
  busy.value = true;
  const outcome = await actions.start(amount.value);
  switch (outcome.status) {
    case "started":
      // Stay in the submitting state: the browser is on its way to the bank.
      await navigateTo(outcome.redirectUrl, { external: true });
      return;
    case "unauthenticated":
      open.value = false;
      break;
    case "invalid":
      serverError.value = outcome.error;
      break;
    case "rate_limited":
      retryMinutes.value = Math.max(1, Math.ceil((outcome.retryAfterSeconds ?? 60) / 60));
      failure.value = "rate_limited";
      break;
    default:
      failure.value = outcome.status;
  }
  busy.value = false;
}

// A dialog forgets what was typed, when it closes and again as it opens (the field's blur on removal
// would otherwise mark a fresh field as touched).
watch(open, () => {
  text.value = "";
  touched.value = false;
  busy.value = false;
  failure.value = null;
  serverError.value = null;
});
</script>

<template>
  <ResponsiveDialog v-model:open="open" data-slot="wallet-topup" :title="t('profile.wallet.topup.title')" :description="t('profile.wallet.topup.description')" :close-label="t('profile.wallet.topup.close')">
    <form :id="FORM_ID" data-slot="wallet-topup-form" class="flex flex-col gap-4" :aria-busy="busy || undefined" novalidate @submit.prevent="onSubmit">
      <TextField
        :model-value="text"
        name="amount"
        numeric
        inputmode="numeric"
        autocomplete="off"
        :label="t('profile.wallet.topup.amountLabel')"
        :placeholder="t('profile.wallet.topup.amountPlaceholder')"
        :helper="helper"
        :error="amountMessage"
        :readonly="busy"
        @update:model-value="onAmountInput($event)"
        @blur="touched = true"
      />
      <p v-if="formMessage" data-slot="wallet-topup-error" :data-error="failure" class="text-shop-destructive text-sm leading-snug" role="alert">{{ formMessage }}</p>
      <p v-if="busy" class="sr-only" role="status">{{ t("profile.wallet.topup.redirecting") }}</p>
    </form>
    <template #footer>
      <ShopButton type="submit" :form="FORM_ID" data-slot="wallet-topup-continue" class="h-11.5 w-full" :loading="busy">
        {{ t("profile.wallet.topup.continue") }}
      </ShopButton>
    </template>
  </ResponsiveDialog>
</template>
