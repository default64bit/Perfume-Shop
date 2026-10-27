<script setup lang="ts">
// The Contact page's message form (contact-page spec "Message form" and "Form states"): submit-time validation with
// the shared schema, per-field errors that clear on edit, a live counter, and the idle / sending / success /
// rate limited / too fast / failed states. No counts or reference numbers are ever shown.
import { IconArrowRight, IconCheck } from "@tabler/icons-vue";
import { CONTACT_MESSAGE_BODY_MAX, CONTACT_MESSAGE_BODY_MIN, CONTACT_MESSAGE_NAME_MAX } from "~~/shared/schemas/contact-message";
import { validateContactFields, type ContactField, type ContactFieldErrors, type ContactValues } from "~~/shared/utils/contact-page";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";

const props = defineProps<{ orderNumber: string | null }>();
const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const contact = useContactMessage();
const prefill = useContactPrefill();

const blank = (): ContactValues => ({ givenName: "", familyName: "", phone: "", message: "" });
const values = reactive<ContactValues>(blank());
const errors = ref<ContactFieldErrors>({});
const honeypot = ref("");
const status = ref<"idle" | "sent">("idle");
const notice = ref<"rate_limited" | "too_fast" | "failed" | null>(null);
// The message keys are lowerCamel; the kind stays the API's status code (and the `data-kind` the tests read).
const NOTICE_KEYS = { rate_limited: "rateLimited", too_fast: "tooFast", failed: "failed" } as const;
const announcement = ref("");
const successTitle = useTemplateRef<HTMLElement>("successTitle");
const touched = new Set<ContactField>();

const fieldId = (field: ContactField) => `contact-${field}`;

// The order line is client-side only: it never reaches the cached HTML nor changes what the server stores.
function applyOrderLine() {
  if (!props.orderNumber || values.message !== "") return;
  values.message = t("contact.form.orderLine", { number: toLocaleDigits(props.orderNumber, digits.value) });
  void nextTick(() => {
    const el = document.getElementById(fieldId("message")) as HTMLTextAreaElement | null;
    el?.setSelectionRange(values.message.length, values.message.length);
  });
}
// A signed-in shopper's details fill only the fields they have not touched.
function applyPrefill() {
  const known = prefill.values.value;
  if (!known) return;
  for (const field of ["givenName", "familyName", "phone"] as const) if (!touched.has(field) && values[field] === "") values[field] = known[field];
}
onMounted(applyOrderLine);
onMounted(() => void contact.refreshToken());
watch(prefill.values, applyPrefill, { immediate: false });
onMounted(applyPrefill);

function edit(field: ContactField, value: string) {
  touched.add(field);
  values[field] = value;
  if (errors.value[field]) errors.value = { ...errors.value, [field]: undefined };
}

const messageLength = computed(() => values.message.length);
const overLimit = computed(() => messageLength.value > CONTACT_MESSAGE_BODY_MAX);
const counter = computed(() => t("contact.form.counter", { count: toLocaleDigits(String(messageLength.value), digits.value), max: toLocaleDigits(String(CONTACT_MESSAGE_BODY_MAX), digits.value) }));

function errorText(field: ContactField): string | undefined {
  const code = errors.value[field];
  if (!code) return undefined;
  const max = toLocaleDigits(String(field === "message" ? CONTACT_MESSAGE_BODY_MAX : CONTACT_MESSAGE_NAME_MAX), digits.value);
  const min = toLocaleDigits(String(CONTACT_MESSAGE_BODY_MIN), digits.value);
  if (code === "required") return t(`contact.form.errors.${field}.required`);
  if (code === "too_long") return t("contact.form.errors.tooLong", { max });
  if (code === "too_short") return t("contact.form.errors.tooShort", { min });
  return t(`contact.form.errors.${field}.invalid`);
}

async function submit() {
  if (contact.sending.value) return;
  notice.value = null;
  const result = validateContactFields(values);
  if (!result.ok) {
    errors.value = result.errors;
    announcement.value = errorText(result.first) ?? "";
    await nextTick();
    document.getElementById(fieldId(result.first))?.focus();
    return;
  }
  errors.value = {};
  announcement.value = "";
  const outcome = await contact.send({ ...values }, honeypot.value);
  if (outcome.status === "sent") {
    status.value = "sent";
    await nextTick();
    successTitle.value?.focus();
    return;
  }
  notice.value = outcome.status;
}

function reset() {
  Object.assign(values, blank());
  touched.clear();
  errors.value = {};
  notice.value = null;
  honeypot.value = "";
  status.value = "idle";
  applyPrefill();
}
</script>

<template>
  <div data-slot="contact-form-card" class="bg-shop-surface border-shop-line rounded-shop-panel border p-6 sm:p-8">
    <h2 class="sr-only">{{ t("contact.form.region") }}</h2>

    <div v-if="status === 'sent'" data-slot="contact-success" role="status" class="flex flex-col items-start gap-4 py-6">
      <span aria-hidden="true" class="bg-shop-success text-shop-inverse-ink inline-flex size-14 items-center justify-center rounded-full motion-safe:animate-in motion-safe:zoom-in-50 motion-safe:duration-300"><IconCheck class="size-7" /></span>
      <h3 ref="successTitle" tabindex="-1" class="text-shop-ink text-2xl font-semibold outline-none">{{ t("contact.form.success.title") }}</h3>
      <p class="text-shop-muted">{{ t("contact.form.success.body") }}</p>
      <ShopButton variant="outline" data-slot="contact-again" @click="reset">{{ t("contact.form.success.again") }}</ShopButton>
    </div>

    <form v-else data-slot="contact-form" class="flex flex-col gap-5" novalidate :aria-busy="contact.sending.value || undefined" @submit.prevent="submit">
      <p v-if="prefill.signedIn.value" data-slot="contact-signed-in-note" class="text-shop-muted text-[13px]">{{ t("contact.form.signedInNote") }}</p>

      <div class="grid gap-5 sm:grid-cols-2">
        <TextField :id="fieldId('givenName')" :model-value="values.givenName" name="givenName" autocomplete="given-name" :label="t('contact.form.givenName')" :error="errorText('givenName')" :disabled="contact.sending.value" @update:model-value="edit('givenName', $event)" />
        <TextField :id="fieldId('familyName')" :model-value="values.familyName" name="familyName" autocomplete="family-name" :label="t('contact.form.familyName')" :error="errorText('familyName')" :disabled="contact.sending.value" @update:model-value="edit('familyName', $event)" />
      </div>

      <TextField :id="fieldId('phone')" :model-value="values.phone" name="phone" type="tel" numeric autocomplete="tel" :label="t('contact.form.phone')" :helper="t('contact.form.phoneHelper')" :error="errorText('phone')" :disabled="contact.sending.value" @update:model-value="edit('phone', $event)" />

      <div class="flex flex-col gap-2">
        <TextField :id="fieldId('message')" :model-value="values.message" name="message" multiline :rows="6" :label="t('contact.form.message')" :error="errorText('message')" :disabled="contact.sending.value" @update:model-value="edit('message', $event)" />
        <p data-slot="contact-counter" :class="['text-[13px]', overLimit ? 'text-shop-destructive' : 'text-shop-muted']" :data-over="overLimit || undefined">{{ counter }}</p>
      </div>

      <!-- Honeypot: invisible to people and assistive technology; a bot that fills it gets a success that stores nothing. -->
      <div aria-hidden="true" class="absolute -start-[9999px] h-0 w-0 overflow-hidden">
        <label>{{ t("contact.form.honeypot") }}<input v-model="honeypot" type="text" name="website" tabindex="-1" autocomplete="off"></label>
      </div>

      <p class="sr-only" role="status" aria-live="polite">{{ announcement }}</p>

      <div
        v-if="notice"
        data-slot="contact-notice"
        :data-kind="notice"
        role="alert"
        :class="['rounded-shop-card border-2 p-4 text-sm', notice === 'failed' ? 'border-shop-destructive' : 'border-shop-warning']"
      >
        <p class="text-shop-ink font-medium">{{ t(`contact.form.notices.${NOTICE_KEYS[notice]}.title`) }}</p>
        <p class="text-shop-muted mt-1">{{ t(`contact.form.notices.${NOTICE_KEYS[notice]}.body`) }}</p>
      </div>

      <div class="flex flex-col items-start gap-3">
        <ShopButton type="submit" data-slot="contact-send" :loading="contact.sending.value" class="h-11 gap-3 ps-5 pe-1.5">
          {{ t("contact.form.send") }}
          <span aria-hidden="true" class="bg-shop-inverse-ink/15 ms-3 inline-flex size-8 items-center justify-center rounded-full"><IconArrowRight class="size-4 rtl:-scale-x-100" /></span>
        </ShopButton>
        <p class="text-shop-muted text-[13px]">{{ t("contact.form.footnote") }}</p>
      </div>
    </form>
  </div>
</template>
