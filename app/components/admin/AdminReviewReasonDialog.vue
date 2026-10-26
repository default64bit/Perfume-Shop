<script setup lang="ts">
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { REVIEW_REASON_MAX, REVIEW_REASON_MIN } from "~~/shared/schemas/admin-reviews";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";

// The Reject and Hide dialog: a required internal reason (trimmed, 3 to 500 characters) with a live
// counter and an inline error. The dialog is the confirmation, so the confirm button is destructive.
// It never closes itself on a failed request: the page keeps it open with the typed reason.
const props = defineProps<{ action: "reject" | "hide"; pending: boolean }>();
const open = defineModel<boolean>("open", { required: true });
const emit = defineEmits<{ confirm: [reason: string] }>();

const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const reason = ref("");
const error = ref<"tooShort" | "tooLong" | null>(null);
const trimmed = computed(() => reason.value.trim());
const counter = computed(() => t("admin.reviews.dialog.counter", { count: toLocaleDigits(String(reason.value.length), digits.value), max: toLocaleDigits(String(REVIEW_REASON_MAX), digits.value) }));

// Each opening starts empty.
watch(open, (isOpen) => {
  if (!isOpen) return;
  reason.value = "";
  error.value = null;
});
watch(reason, () => (error.value = null));

function submit() {
  if (props.pending) return;
  if (trimmed.value.length < REVIEW_REASON_MIN) error.value = "tooShort";
  else if (trimmed.value.length > REVIEW_REASON_MAX) error.value = "tooLong";
  else emit("confirm", trimmed.value);
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="sm:max-w-md" data-slot="review-reason-dialog">
      <DialogHeader>
        <DialogTitle>{{ t(`admin.reviews.dialog.${action}.title`) }}</DialogTitle>
        <DialogDescription>{{ t(`admin.reviews.dialog.${action}.description`) }}</DialogDescription>
      </DialogHeader>
      <form class="grid gap-4" novalidate @submit.prevent="submit">
        <div class="grid gap-1.5">
          <Label for="review-reason">{{ t("admin.reviews.dialog.reasonLabel") }}</Label>
          <Textarea
            id="review-reason"
            v-model="reason"
            rows="4"
            :maxlength="REVIEW_REASON_MAX"
            :aria-invalid="Boolean(error)"
            :aria-describedby="error ? 'review-reason-error review-reason-counter' : 'review-reason-counter'"
          />
          <div class="flex items-start justify-between gap-2 text-sm">
            <p v-if="error" id="review-reason-error" class="text-destructive" role="alert">{{ t(`admin.reviews.dialog.errors.${error}`, { min: toLocaleDigits(String(REVIEW_REASON_MIN), digits) }) }}</p>
            <span v-else />
            <span id="review-reason-counter" class="text-muted-foreground shrink-0 tabular-nums" data-slot="reason-counter">{{ counter }}</span>
          </div>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" :disabled="pending" @click="open = false">{{ t("admin.reviews.dialog.cancel") }}</Button>
          <Button type="submit" variant="destructive" :loading="pending">{{ t(`admin.reviews.dialog.${action}.confirm`) }}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
