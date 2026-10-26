<script setup lang="ts">
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { parseTrackingCode } from "~~/shared/utils/tracking-code";

// The tracking-code form of Mark shipped (optional code) and Edit tracking code (shipped or delivered; sends no
// text). The code is checked inline with the same rules as the server; a blank value means no code. The dialog
// never closes itself on a failed request: the page keeps it open with what was typed.
const props = defineProps<{ mode: "ship" | "edit"; orderNumber: string; initialCode: string | null; pending: boolean }>();
const open = defineModel<boolean>("open", { required: true });
const emit = defineEmits<{ confirm: [code: string | null] }>();
const { t } = useI18n();

const code = ref("");
const error = ref(false);
watch(open, (isOpen) => {
  if (!isOpen) return;
  code.value = props.mode === "edit" ? (props.initialCode ?? "") : "";
  error.value = false;
});
watch(code, () => (error.value = false));

function submit() {
  if (props.pending) return;
  const parsed = parseTrackingCode(code.value);
  if (!parsed.ok) error.value = true;
  else emit("confirm", parsed.code);
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="sm:max-w-md" :data-slot="`order-${mode}-dialog`">
      <DialogHeader>
        <DialogTitle>{{ mode === "ship" ? t("admin.orders.detail.dialogs.ship.title", { number: orderNumber }) : t("admin.orders.detail.dialogs.tracking.title") }}</DialogTitle>
        <DialogDescription>{{ mode === "ship" ? t("admin.orders.detail.dialogs.ship.description") : t("admin.orders.detail.dialogs.tracking.description") }}</DialogDescription>
      </DialogHeader>
      <form class="grid gap-4" novalidate @submit.prevent="submit">
        <div class="grid gap-1.5">
          <Label for="order-tracking-code">{{ t("admin.orders.detail.dialogs.trackingField.label") }}</Label>
          <Input id="order-tracking-code" v-model="code" dir="ltr" autocomplete="off" :aria-invalid="error" :aria-describedby="error ? 'order-tracking-error order-tracking-hint' : 'order-tracking-hint'" />
          <p id="order-tracking-hint" class="text-muted-foreground text-xs">{{ t("admin.orders.detail.dialogs.trackingField.hint") }}</p>
          <p v-if="error" id="order-tracking-error" class="text-destructive text-sm" role="alert">{{ t("admin.orders.detail.dialogs.errors.invalidTrackingCode") }}</p>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" :disabled="pending" @click="open = false">{{ t("admin.orders.detail.dialogs.cancel") }}</Button>
          <Button type="submit" :loading="pending">{{ mode === "ship" ? t("admin.orders.detail.dialogs.ship.confirm") : t("admin.orders.detail.dialogs.tracking.save") }}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
