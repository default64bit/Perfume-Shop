<script setup lang="ts">
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { deliveryCorrectionBodySchema, CORRECTION_REASON_MAX, CORRECTION_REASON_MIN, type AdminOrderDestination } from "~~/shared/schemas/admin-order-detail";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { errorKey } from "~~/shared/utils/shop-settings";

// Correct delivery details (admin-orders spec "Pre-shipment delivery correction"): the active destination,
// prefilled, plus a required internal reason of 3 to 500 characters. The form checks with the server's schema;
// a failed request keeps the dialog open with the server's field errors.
const props = defineProps<{ destination: AdminOrderDestination; pending: boolean; serverErrors: Record<string, string[]> }>();
const open = defineModel<boolean>("open", { required: true });
const emit = defineEmits<{ confirm: [body: Record<string, unknown>] }>();
const { t, te, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));

const FIELDS = [
  { key: "recipientGivenName", label: "givenName", dir: undefined },
  { key: "recipientFamilyName", label: "familyName", dir: undefined },
  { key: "recipientPhone", label: "phone", dir: "ltr" },
  { key: "province", label: "province", dir: undefined },
  { key: "city", label: "city", dir: undefined },
  { key: "postalCode", label: "postalCode", dir: "ltr" },
] as const;

const form = reactive({ recipientGivenName: "", recipientFamilyName: "", recipientPhone: "", province: "", city: "", postalCode: "", addressText: "", reason: "" });
const errors = ref<Record<string, string>>({});
const clearErrors = () => (errors.value = {});

watch(open, (isOpen) => {
  if (!isOpen) return;
  const d = props.destination;
  Object.assign(form, {
    recipientGivenName: d.recipientGivenName ?? "",
    recipientFamilyName: d.recipientFamilyName ?? "",
    recipientPhone: d.recipientPhone.replace(/^\+98/, "0"),
    province: d.province,
    city: d.city,
    postalCode: d.postalCode,
    addressText: d.addressText,
    reason: "",
  });
  clearErrors();
});
watch(
  () => props.serverErrors,
  (next) => {
    clearErrors();
    for (const [field, messages] of Object.entries(next)) errors.value[field] = messages[0] ?? "invalid";
  },
);

function submit() {
  if (props.pending) return;
  clearErrors();
  const parsed = deliveryCorrectionBodySchema.safeParse(form);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) errors.value[String(issue.path[0] ?? "form")] ??= issue.message;
    return;
  }
  emit("confirm", parsed.data);
}
const message = (field: string) => {
  const code = errors.value[field];
  if (!code) return "";
  const key = `admin.orders.detail.dialogs.errors.${errorKey(code)}`;
  return t(te(key) ? key : "admin.orders.detail.dialogs.errors.invalid", { min: toLocaleDigits(String(CORRECTION_REASON_MIN), digits.value) });
};
const counter = computed(() => t("admin.orders.detail.dialogs.correction.counter", { count: toLocaleDigits(String(form.reason.length), digits.value), max: toLocaleDigits(String(CORRECTION_REASON_MAX), digits.value) }));
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="max-h-[90dvh] overflow-y-auto sm:max-w-xl" data-slot="order-correction-dialog">
      <DialogHeader>
        <DialogTitle>{{ t("admin.orders.detail.dialogs.correction.title") }}</DialogTitle>
        <DialogDescription>{{ t("admin.orders.detail.dialogs.correction.description") }}</DialogDescription>
      </DialogHeader>
      <form class="grid gap-4" novalidate @submit.prevent="submit">
        <p v-if="errors.form" class="text-destructive text-sm" role="alert" data-slot="correction-form-error">{{ message("form") }}</p>
        <div class="grid gap-4 sm:grid-cols-2">
          <div v-for="field in FIELDS" :key="field.key" class="grid gap-1.5">
            <Label :for="`correction-${field.key}`">{{ t(`admin.orders.detail.dialogs.correction.${field.label}`) }}</Label>
            <AdminProvinceSelect
              v-if="field.key === 'province'"
              :id="`correction-${field.key}`"
              v-model="form.province"
              :placeholder="t('admin.orders.detail.dialogs.correction.provincePlaceholder')"
              :empty-label="t('admin.orders.detail.dialogs.correction.provinceEmpty')"
              :invalid="Boolean(errors.province)"
              :aria-describedby="errors.province ? 'correction-province-error' : undefined"
            />
            <Input v-else :id="`correction-${field.key}`" v-model="form[field.key]" :dir="field.dir" :aria-invalid="Boolean(errors[field.key])" :aria-describedby="errors[field.key] ? `correction-${field.key}-error` : undefined" />
            <p v-if="errors[field.key]" :id="`correction-${field.key}-error`" class="text-destructive text-sm" role="alert">{{ message(field.key) }}</p>
          </div>
        </div>
        <div class="grid gap-1.5">
          <Label for="correction-addressText">{{ t("admin.orders.detail.dialogs.correction.addressText") }}</Label>
          <Textarea id="correction-addressText" v-model="form.addressText" rows="3" :aria-invalid="Boolean(errors.addressText)" :aria-describedby="errors.addressText ? 'correction-addressText-error' : undefined" />
          <p v-if="errors.addressText" id="correction-addressText-error" class="text-destructive text-sm" role="alert">{{ message("addressText") }}</p>
        </div>
        <div class="grid gap-1.5">
          <Label for="correction-reason">{{ t("admin.orders.detail.dialogs.correction.reason") }}</Label>
          <Textarea id="correction-reason" v-model="form.reason" rows="3" :maxlength="CORRECTION_REASON_MAX" :aria-invalid="Boolean(errors.reason)" :aria-describedby="errors.reason ? 'correction-reason-error correction-reason-hint' : 'correction-reason-hint'" />
          <div class="flex items-start justify-between gap-2 text-sm">
            <div class="grid gap-1">
              <p id="correction-reason-hint" class="text-muted-foreground text-xs">{{ t("admin.orders.detail.dialogs.correction.reasonHint") }}</p>
              <p v-if="errors.reason" id="correction-reason-error" class="text-destructive" role="alert">{{ message("reason") }}</p>
            </div>
            <span class="text-muted-foreground shrink-0 tabular-nums" data-slot="reason-counter">{{ counter }}</span>
          </div>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" :disabled="pending" @click="open = false">{{ t("admin.orders.detail.dialogs.cancel") }}</Button>
          <Button type="submit" :loading="pending">{{ t("admin.orders.detail.dialogs.correction.save") }}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
