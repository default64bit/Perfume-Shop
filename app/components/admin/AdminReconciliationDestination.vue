<script setup lang="ts">
import { toast } from "vue-sonner";
import { Button } from "@/components/ui/button";
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";
import { useRevealCaseDestination } from "~/composables/admin/useAdminReconciliation";
import type { RevealedDestination } from "~~/shared/schemas/admin-refunds";
import { parseApiError } from "~~/shared/utils/api-error-client";

// The shopper's return destination on a case (refunds spec "Encryption and reveal"): what was supplied (kind and day,
// never the value) and, for an admin with `view-refund-destinations`, an audited Reveal. The value lives in this
// component's state only (no query cache, no storage): it hides after a minute, on demand, when the case changes and
// when the Sheet goes away.
const props = defineProps<{ caseId: string; destination: { kind: "card" | "iban"; addedAt: string }; canReveal: boolean }>();
const emit = defineEmits<{ stale: [] }>();
const { t, date } = useAdminOrderFormat();
const reveal = useRevealCaseDestination();

const REVEAL_SECONDS = 60;
const revealed = ref<RevealedDestination | null>(null);
const copied = ref(false);
let hideTimer: ReturnType<typeof setTimeout> | undefined;
let copiedTimer: ReturnType<typeof setTimeout> | undefined;
const hide = () => {
  clearTimeout(hideTimer);
  revealed.value = null;
  copied.value = false;
};
async function show() {
  try {
    revealed.value = await reveal.mutateAsync({ id: props.caseId });
    clearTimeout(hideTimer);
    hideTimer = setTimeout(hide, REVEAL_SECONDS * 1000);
  } catch (error) {
    const status = parseApiError(error).status;
    if (status === 403 || status === 404 || status === 409) emit("stale");
    else toast.error(t("admin.reconciliation.destination.revealFailed"));
  } finally {
    reveal.reset();
  }
}
async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    copied.value = true;
    clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => (copied.value = false), 2000);
  } catch {
    // Copying is a convenience: the value stays on screen to select.
  }
}
watch(() => [props.caseId, props.destination.addedAt], hide);
onBeforeUnmount(() => {
  hide();
  clearTimeout(copiedTimer);
});
</script>

<template>
  <section class="grid gap-2" data-slot="case-destination">
    <p class="font-medium" data-slot="case-destination-line">{{ t(`admin.reconciliation.destination.${destination.kind}`, { date: date(destination.addedAt) }) }}</p>
    <div v-if="revealed" class="bg-muted/50 grid gap-2 rounded-md p-3" role="group" :aria-label="t('admin.reconciliation.destination.revealedTitle')" data-slot="case-revealed">
      <div class="grid gap-0.5">
        <span class="text-muted-foreground text-xs">{{ t(`admin.reconciliation.destination.revealed.${revealed.kind}`) }}</span>
        <span dir="ltr" class="justify-self-start font-mono font-medium tabular-nums" data-slot="case-revealed-value">{{ revealed.value }}</span>
      </div>
      <div class="grid gap-0.5">
        <span class="text-muted-foreground text-xs">{{ t("admin.reconciliation.destination.revealed.holder") }}</span>
        <span data-slot="case-revealed-holder">{{ revealed.holderName }}</span>
      </div>
      <p class="text-muted-foreground text-xs">{{ t("admin.reconciliation.destination.autoHide") }}</p>
      <div class="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" data-slot="case-copy" @click="copy(revealed.value)">{{ copied ? t("admin.reconciliation.destination.copied") : t("admin.reconciliation.destination.copy") }}</Button>
        <Button type="button" variant="outline" size="sm" data-slot="case-hide" @click="hide">{{ t("admin.reconciliation.destination.hide") }}</Button>
      </div>
    </div>
    <div v-else-if="canReveal" class="flex">
      <Button type="button" variant="outline" size="sm" data-slot="case-reveal" :loading="reveal.isPending.value" @click="show">{{ t("admin.reconciliation.destination.reveal") }}</Button>
    </div>
    <p v-else class="text-muted-foreground" data-slot="case-no-reveal">{{ t("admin.reconciliation.destination.noPermission") }}</p>
  </section>
</template>
