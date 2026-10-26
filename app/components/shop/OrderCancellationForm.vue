<script setup lang="ts">
import { CANCELLATION_NOTE_MAX, CANCELLATION_REASONS, cancellationRequestBodySchema, type CancellationRequestBody } from "~~/shared/schemas/cancellation-requests";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { errorKey } from "~~/shared/utils/shop-settings";

// The second step of the order dialog (profile spec "Cancellation request from the dialog"): a radio list of
// reasons, a note of up to 500 characters (required for "Other") and the confirm that a request cannot be
// withdrawn. It checks with the server's schema; a failed send keeps what was typed.
const props = defineProps<{ pending: boolean; error: "failed" | "invalid" | null }>();
const emit = defineEmits<{ submit: [body: CancellationRequestBody]; back: [] }>();
const { t, te, locale } = useI18n();
const lang = computed(() => (locale.value === "en" ? "en" : "fa"));

const reason = ref<string | null>(null);
const note = ref("");
const errors = ref<{ reason?: string; note?: string }>({});
watch([reason, note], () => (errors.value = {}));

const camel = (value: string) => errorKey(value);
const noteRequired = computed(() => reason.value === "other");
const counter = computed(() => t("profile.orders.dialog.cancellationForm.counter", { count: toLocaleDigits(String(note.value.length), lang.value), max: toLocaleDigits(String(CANCELLATION_NOTE_MAX), lang.value) }));

function submit() {
  if (props.pending) return;
  const parsed = cancellationRequestBodySchema.safeParse({ reason: reason.value ?? undefined, note: note.value });
  if (parsed.success) return emit("submit", parsed.data);
  const next: { reason?: string; note?: string } = {};
  for (const issue of parsed.error.issues) {
    const field = issue.path[0] === "note" ? "note" : "reason";
    next[field] ??= field === "reason" ? "reasonRequired" : issue.message === "required" ? "noteRequired" : errorKey(issue.message);
  }
  errors.value = next;
}
const message = (field: "reason" | "note") => {
  const code = errors.value[field];
  if (!code) return "";
  const key = `profile.orders.dialog.cancellationForm.errors.${code}`;
  return te(key) ? t(key) : t("profile.orders.dialog.errors.failed");
};
</script>

<template>
  <form data-slot="order-cancellation-form" class="flex flex-col gap-5" novalidate @submit.prevent="submit">
    <h3 class="text-shop-ink text-base font-semibold">{{ t("profile.orders.dialog.cancellationForm.title") }}</h3>
    <fieldset class="flex flex-col gap-3" :aria-describedby="errors.reason ? 'cancel-reason-error' : undefined">
      <legend class="text-shop-ink mb-1 text-sm font-medium">{{ t("profile.orders.dialog.cancellationForm.reasonLegend") }}</legend>
      <ShopRadio v-for="code in CANCELLATION_REASONS" :key="code" v-model="reason" name="cancellation-reason" :value="code" :data-reason="code">{{ t(`profile.orders.dialog.cancellationForm.reasons.${camel(code)}`) }}</ShopRadio>
      <p v-if="errors.reason" id="cancel-reason-error" role="alert" class="text-shop-destructive text-sm">{{ message("reason") }}</p>
    </fieldset>
    <TextField
      v-model="note"
      multiline
      :rows="3"
      :maxlength="CANCELLATION_NOTE_MAX"
      :label="t(noteRequired ? 'profile.orders.dialog.cancellationForm.noteRequired' : 'profile.orders.dialog.cancellationForm.noteOptional')"
      :error="errors.note ? message('note') : undefined"
      :helper="counter"
      :required="noteRequired"
      data-slot="cancellation-note"
    />
    <p data-slot="cancellation-confirm-note" class="bg-shop-soft text-shop-ink rounded-2xl px-4 py-3 text-sm">{{ t("profile.orders.dialog.cancellationForm.confirmNote") }}</p>
    <p v-if="error" data-slot="order-error" role="alert" class="text-shop-destructive text-sm">{{ t(`profile.orders.dialog.errors.${error === "invalid" ? "failed" : error}`) }}</p>
    <div class="flex flex-wrap gap-2">
      <ShopButton type="button" variant="outline" data-slot="cancellation-back" :disabled="pending" @click="emit('back')">{{ t("profile.orders.dialog.cancellationForm.back") }}</ShopButton>
      <ShopButton type="submit" data-slot="cancellation-submit" :loading="pending">{{ t("profile.orders.dialog.cancellationForm.submit") }}</ShopButton>
    </div>
  </form>
</template>
