<script setup lang="ts">
import { parseRefundDestination, type DestinationKind } from "~~/shared/utils/refund-destination";
import { errorKey } from "~~/shared/utils/shop-settings";
import { DESTINATION_KINDS } from "~~/shared/utils/refund-destination";
import { formatToman } from "~~/shared/utils/mega-menu";

// The refund-details step of the order dialog (refunds spec "Refund details form"): Card or IBAN (Sheba) and the
// account holder's name, with the note that nothing about PIN, CVV or expiry is ever asked. Checked with the shared
// rules; the server checks again. A failed save keeps what was typed. The value lives only in this form's state and
// the request body: it is cleared when the step closes and never shown again by the shop.
const props = defineProps<{ pending: boolean; error: "failed" | null; changing: boolean; amountToman: number; serverErrors: Record<string, string[]>; purpose?: "refund" | "return" }>();
const prefix = computed(() => (props.purpose === "return" ? "returnForm" : "refundForm"));
const emit = defineEmits<{ submit: [body: { kind: DestinationKind; value: string; holderName: string }]; back: [] }>();
const { t, te, locale } = useI18n();
const lang = computed(() => (locale.value === "en" ? "en" : "fa"));

const kind = ref<DestinationKind>("card");
const value = ref("");
const holderName = ref("");
const errors = ref<Partial<Record<"kind" | "value" | "holderName", string>>>({});
watch([kind, value, holderName], () => (errors.value = {}));
watch(
  () => props.serverErrors,
  (next) => {
    const mapped: typeof errors.value = {};
    for (const field of ["kind", "value", "holderName"] as const) if (next[field]?.[0]) mapped[field] = next[field]![0];
    errors.value = mapped;
  },
);
onBeforeUnmount(() => {
  value.value = "";
  holderName.value = "";
});

function submit() {
  if (props.pending) return;
  const parsed = parseRefundDestination({ kind: kind.value, value: value.value, holderName: holderName.value });
  if (parsed.ok) return emit("submit", { kind: parsed.kind, value: parsed.value, holderName: parsed.holderName });
  errors.value = parsed.errors;
}
const message = (field: "kind" | "value" | "holderName") => {
  const code = errors.value[field];
  if (!code) return undefined;
  const key = `profile.orders.dialog.refundForm.errors.${errorKey(code)}`;
  return te(key) ? t(key) : t("profile.orders.dialog.errors.failed");
};
const label = computed(() => t(`profile.orders.dialog.refundForm.${kind.value === "card" ? "cardLabel" : "ibanLabel"}`));
const helper = computed(() => t(`profile.orders.dialog.refundForm.${kind.value === "card" ? "cardHelper" : "ibanHelper"}`));
</script>

<template>
  <form data-slot="order-refund-form" class="flex flex-col gap-5" novalidate @submit.prevent="submit">
    <div class="flex flex-col gap-1">
      <h3 class="text-shop-ink text-base font-semibold">{{ t(`profile.orders.dialog.${prefix}.${changing ? "changeTitle" : "addTitle"}`) }}</h3>
      <p class="text-shop-muted text-sm">{{ t(`profile.orders.dialog.${prefix}.intro`, { amount: formatToman(amountToman, lang) }) }}</p>
    </div>
    <fieldset class="flex flex-col gap-3" :aria-describedby="errors.kind ? 'refund-kind-error' : undefined">
      <legend class="text-shop-ink mb-1 text-sm font-medium">{{ t("profile.orders.dialog.refundForm.kindLegend") }}</legend>
      <ShopRadio v-for="option in DESTINATION_KINDS" :key="option" v-model="kind" name="refund-kind" :value="option">{{ t(`profile.orders.dialog.refundForm.kinds.${option}`) }}</ShopRadio>
      <p v-if="errors.kind" id="refund-kind-error" role="alert" class="text-shop-destructive text-sm">{{ message("kind") }}</p>
    </fieldset>
    <TextField v-model="value" numeric dir="ltr" autocomplete="off" :label="label" :helper="helper" :error="message('value')" data-slot="refund-value" />
    <TextField v-model="holderName" autocomplete="off" :label="t('profile.orders.dialog.refundForm.holderLabel')" :helper="t('profile.orders.dialog.refundForm.holderHelper')" :error="message('holderName')" data-slot="refund-holder" />
    <p data-slot="refund-safety-note" class="bg-shop-soft text-shop-ink rounded-2xl px-4 py-3 text-sm">{{ t("profile.orders.dialog.refundForm.safety") }}</p>
    <p v-if="error" data-slot="order-error" role="alert" class="text-shop-destructive text-sm">{{ t("profile.orders.dialog.errors.failed") }}</p>
    <div class="flex flex-wrap gap-2">
      <ShopButton type="button" variant="outline" data-slot="refund-back" :disabled="pending" @click="emit('back')">{{ t("profile.orders.dialog.refundForm.back") }}</ShopButton>
      <ShopButton type="submit" data-slot="refund-submit" :loading="pending">{{ t(`profile.orders.dialog.${prefix}.submit`) }}</ShopButton>
    </div>
  </form>
</template>
