<script setup lang="ts">
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { REJECTION_REASON_MAX, REJECTION_REASON_MIN, rejectBodySchema } from "~~/shared/schemas/cancellation-requests";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { errorKey } from "~~/shared/utils/shop-settings";

// Reject a cancellation request (admin-cancellation-requests spec "Reject"): a required reason of 5 to 300
// characters, written for the shopper, who reads it verbatim. Checked with the server's schema. The dialog
// never closes itself on a failed request: the page keeps it open with what was typed.
const props = defineProps<{ pending: boolean }>();
const open = defineModel<boolean>("open", { required: true });
const emit = defineEmits<{ confirm: [reason: string] }>();
const { t, te, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));

const reason = ref("");
const error = ref<string | null>(null);
watch(open, (isOpen) => {
  if (!isOpen) return;
  reason.value = "";
  error.value = null;
});
watch(reason, () => (error.value = null));

function submit() {
  if (props.pending) return;
  const parsed = rejectBodySchema.safeParse({ reason: reason.value });
  if (!parsed.success) error.value = parsed.error.issues[0]?.message ?? "required";
  else emit("confirm", parsed.data.reason);
}
const message = computed(() => {
  if (!error.value) return "";
  const key = `admin.orders.detail.request.rejectDialog.errors.${errorKey(error.value)}`;
  return t(te(key) ? key : "admin.orders.detail.request.rejectDialog.errors.required", { min: toLocaleDigits(String(REJECTION_REASON_MIN), digits.value) });
});
const counter = computed(() => t("admin.orders.detail.request.rejectDialog.counter", { count: toLocaleDigits(String(reason.value.length), digits.value), max: toLocaleDigits(String(REJECTION_REASON_MAX), digits.value) }));
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="sm:max-w-md" data-slot="request-reject-dialog">
      <DialogHeader>
        <DialogTitle>{{ t("admin.orders.detail.request.rejectDialog.title") }}</DialogTitle>
        <DialogDescription>{{ t("admin.orders.detail.request.rejectDialog.description") }}</DialogDescription>
      </DialogHeader>
      <form class="grid gap-4" novalidate @submit.prevent="submit">
        <div class="grid gap-1.5">
          <Label for="reject-reason">{{ t("admin.orders.detail.request.rejectDialog.label") }}</Label>
          <Textarea id="reject-reason" v-model="reason" rows="4" :maxlength="REJECTION_REASON_MAX" :aria-invalid="Boolean(error)" :aria-describedby="error ? 'reject-reason-error reject-reason-helper' : 'reject-reason-helper'" />
          <div class="flex items-start justify-between gap-2 text-sm">
            <div class="grid gap-1">
              <p id="reject-reason-helper" class="text-muted-foreground text-xs">{{ t("admin.orders.detail.request.rejectDialog.helper") }}</p>
              <p v-if="error" id="reject-reason-error" class="text-destructive" role="alert">{{ message }}</p>
            </div>
            <span class="text-muted-foreground shrink-0 tabular-nums" data-slot="reason-counter">{{ counter }}</span>
          </div>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" :disabled="pending" @click="open = false">{{ t("admin.orders.detail.dialogs.cancel") }}</Button>
          <Button type="submit" variant="destructive" :loading="pending">{{ t("admin.orders.detail.request.rejectDialog.confirm") }}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
