<script setup lang="ts">
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import AdminDayInput from "~/components/admin/AdminDayInput.vue";
import { EXTERNAL_REFERENCE_MAX, recordTransferBodySchema } from "~~/shared/schemas/admin-refunds";
import { errorKey } from "~~/shared/utils/shop-settings";
import { tehranToday } from "~~/shared/utils/tehran-time";

// Record transfer (refunds spec "Bank transfer"): the bank's reference (1 to 100 characters) and the day the transfer
// was made, which defaults to today, is never in the future and never before the method was chosen. The amount is
// the payable total, shown and not editable. Checked here and again by the server, whose field errors are shown.
const props = defineProps<{ amountText: string; chosenOn: string | null; pending: boolean; serverErrors: Record<string, string[]> }>();
const open = defineModel<boolean>("open", { required: true });
const emit = defineEmits<{ confirm: [body: { externalReference: string; transferredOn: string }] }>();
const { t, te } = useI18n();

const reference = ref("");
const day = ref("");
const errors = ref<Record<string, string>>({});
watch(open, (isOpen) => {
  if (!isOpen) return;
  reference.value = "";
  day.value = tehranToday();
  errors.value = {};
});
watch([reference, day], () => (errors.value = {}));
watch(
  () => props.serverErrors,
  (next) => {
    const mapped: Record<string, string> = {};
    for (const [field, messages] of Object.entries(next)) if (messages[0]) mapped[field] = messages[0];
    errors.value = mapped;
  },
);

function submit() {
  if (props.pending) return;
  const parsed = recordTransferBodySchema.safeParse({ externalReference: reference.value, transferredOn: day.value });
  if (!parsed.success) {
    const next: Record<string, string> = {};
    for (const issue of parsed.error.issues) next[String(issue.path[0] ?? "form")] ??= issue.message;
    errors.value = next;
    return;
  }
  // The server is the authority on the future and on the choice date; the form only saves a round trip.
  if (parsed.data.transferredOn > tehranToday()) errors.value = { transferredOn: "in_future" };
  else if (props.chosenOn && parsed.data.transferredOn < props.chosenOn) errors.value = { transferredOn: "before_choice" };
  else emit("confirm", parsed.data);
}
const message = (field: string) => {
  const code = errors.value[field];
  if (!code) return "";
  const key = `admin.orders.detail.refund.recordDialog.errors.${errorKey(code)}`;
  return t(te(key) ? key : "admin.orders.detail.refund.recordDialog.errors.invalid");
};
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="sm:max-w-md" data-slot="record-transfer-dialog">
      <DialogHeader>
        <DialogTitle>{{ t("admin.orders.detail.refund.recordDialog.title") }}</DialogTitle>
        <DialogDescription>{{ t("admin.orders.detail.refund.recordDialog.description") }}</DialogDescription>
      </DialogHeader>
      <form class="grid gap-4" novalidate @submit.prevent="submit">
        <div class="grid gap-1.5">
          <span class="text-sm font-medium">{{ t("admin.orders.detail.refund.recordDialog.amount") }}</span>
          <p class="text-base font-semibold tabular-nums" data-slot="record-amount">{{ amountText }}</p>
        </div>
        <div class="grid gap-1.5">
          <Label for="transfer-reference">{{ t("admin.orders.detail.refund.recordDialog.reference") }}</Label>
          <Input id="transfer-reference" v-model="reference" dir="ltr" autocomplete="off" :maxlength="EXTERNAL_REFERENCE_MAX" :aria-invalid="Boolean(errors.externalReference)" :aria-describedby="errors.externalReference ? 'transfer-reference-error' : undefined" />
          <p v-if="errors.externalReference" id="transfer-reference-error" class="text-destructive text-sm" role="alert">{{ message("externalReference") }}</p>
        </div>
        <div class="grid gap-1.5" role="group" aria-labelledby="transfer-date-label">
          <span id="transfer-date-label" class="text-sm font-medium">{{ t("admin.orders.detail.refund.recordDialog.date") }}</span>
          <AdminDayInput v-model="day" :label="t('admin.orders.detail.refund.recordDialog.date')" :placeholder="t('admin.orders.detail.refund.recordDialog.datePlaceholder')" :clear-label="t('admin.orders.detail.refund.recordDialog.dateClear')" />
          <p v-if="errors.transferredOn" class="text-destructive text-sm" role="alert" data-slot="record-date-error">{{ message("transferredOn") }}</p>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" :disabled="pending" @click="open = false">{{ t("admin.orders.detail.dialogs.cancel") }}</Button>
          <Button type="submit" :loading="pending">{{ t("admin.orders.detail.refund.recordDialog.confirm") }}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
