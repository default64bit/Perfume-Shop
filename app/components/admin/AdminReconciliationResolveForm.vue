<script setup lang="ts">
import { toast } from "vue-sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import AdminDayInput from "~/components/admin/AdminDayInput.vue";
import AdminReconciliationDestination from "~/components/admin/AdminReconciliationDestination.vue";
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";
import { useReconciliationMutations } from "~/composables/admin/useAdminReconciliation";
import { EVIDENCE_MAX, RESOLUTION_REASON_MAX, TRANSFER_REFERENCE_MAX, resolveBodySchema, type ReconciliationCaseDetail, type ReconciliationResolution } from "~~/shared/schemas/admin-reconciliation";
import { parseApiError, parseFieldErrors } from "~~/shared/utils/api-error-client";
import { normalizeDigits } from "~~/shared/utils/phone";
import { errorKey } from "~~/shared/utils/shop-settings";
import { tehranToday } from "~~/shared/utils/tehran-time";

// The resolution form of an open case (admin-payment-reconciliation spec "Resolutions by subject"). A top-up is
// credited or closed as no money received; an order has the money returned or is closed as no money received. Every
// resolution carries the evidence reference (for example the portal transaction id) and an internal reason the shopper
// never sees. A credit or a return names the confirmed amount (it starts at the expected one; a different amount needs
// its mismatch reason); a return also needs the shopper's destination (Ask for return details, then Reveal), the bank
// transfer reference and the day. The server checks everything again; its field errors are shown here.
const props = defineProps<{ detail: ReconciliationCaseDetail }>();
const { t, te, money, num } = useAdminOrderFormat();
const mutations = useReconciliationMutations();

const isOrder = computed(() => props.detail.subject.kind === "order");
const mainResolution = computed<ReconciliationResolution>(() => (isOrder.value ? "manual_return" : "wallet_credit"));
const destination = computed(() => props.detail.returnDetails?.destination ?? null);
const asked = computed(() => Boolean(props.detail.returnDetails));
const choices = computed<ReconciliationResolution[]>(() => [mainResolution.value, "no_funds_received"]);

const resolution = ref<ReconciliationResolution | "">("");
const evidence = ref("");
const reason = ref("");
const amountText = ref(String(props.detail.expectedAmountToman));
const mismatch = ref("");
const transferReference = ref("");
const day = ref(tehranToday());
const errors = ref<Record<string, string>>({});
watch([resolution, evidence, reason, amountText, mismatch, transferReference, day], () => (errors.value = {}));
// Another case starts afresh.
watch(
  () => props.detail.id,
  () => {
    resolution.value = "";
    evidence.value = reason.value = mismatch.value = transferReference.value = "";
    amountText.value = String(props.detail.expectedAmountToman);
    day.value = tehranToday();
    errors.value = {};
  },
);

const amount = computed(() => {
  const cleaned = normalizeDigits(amountText.value).replace(/[\s,٬.]/g, "");
  return /^\d+$/.test(cleaned) ? Number(cleaned) : Number.NaN;
});
const differs = computed(() => resolution.value !== "no_funds_received" && Number.isFinite(amount.value) && amount.value !== props.detail.expectedAmountToman);
const needsAmount = computed(() => resolution.value === "wallet_credit" || resolution.value === "manual_return");
const customerName = computed(() => props.detail.customer.name || props.detail.customer.phone);

function body(): Record<string, unknown> {
  const out: Record<string, unknown> = { resolution: resolution.value, evidenceReference: evidence.value, reason: reason.value };
  if (needsAmount.value) {
    out.confirmedAmountToman = amount.value;
    if (differs.value) out.amountMismatchReason = mismatch.value;
  }
  if (resolution.value === "manual_return") {
    out.externalReference = transferReference.value;
    out.transferredOn = day.value;
  }
  return out;
}

const confirmOpen = ref(false);
const pending = computed(() => mutations.resolve.isPending.value || mutations.requestDetails.isPending.value);

function check(): boolean {
  if (!resolution.value) {
    errors.value = { resolution: "required" };
    return false;
  }
  const next: Record<string, string> = {};
  const parsed = resolveBodySchema.safeParse(body());
  if (!parsed.success) for (const issue of parsed.error.issues) next[String(issue.path[0] ?? "form")] ??= issue.message;
  if (differs.value && !mismatch.value.trim()) next.amountMismatchReason = "required";
  if (resolution.value === "manual_return" && !destination.value) next.resolution = "details_missing";
  if (resolution.value === "manual_return" && day.value > tehranToday()) next.transferredOn = "in_future";
  errors.value = next;
  return Object.keys(next).length === 0;
}

function submit() {
  if (pending.value || !check()) return;
  if (resolution.value === "wallet_credit") confirmOpen.value = true;
  else void send();
}

async function send() {
  try {
    await mutations.resolve.mutateAsync({ id: props.detail.id, body: body() });
    confirmOpen.value = false;
    toast.success(t("admin.reconciliation.toast.resolved"));
  } catch (error) {
    confirmOpen.value = false;
    const parsed = parseApiError(error);
    if (parsed.status === 400 && parsed.code === "validation_failed") {
      const fields = parseFieldErrors(error);
      errors.value = Object.fromEntries(Object.entries(fields).flatMap(([field, messages]) => (messages[0] ? [[field, messages[0]]] : [])));
    } else if (parsed.code === "case_already_resolved") {
      toast.error(t("admin.reconciliation.toast.alreadyResolved"));
      await mutations.refresh();
    } else if (parsed.code === "case_subject_live" || parsed.code === "own_case" || parsed.status === 403 || parsed.status === 404) {
      toast.error(t("admin.reconciliation.toast.stale"));
      await mutations.refresh();
    } else if (parsed.code === "refund_destination_missing") {
      toast.error(t("admin.reconciliation.toast.detailsMissing"));
      await mutations.refresh();
    } else toast.error(t("admin.reconciliation.toast.failed"));
  } finally {
    mutations.resolve.reset();
  }
}

async function askForDetails() {
  try {
    await mutations.requestDetails.mutateAsync({ id: props.detail.id });
    toast.success(t("admin.reconciliation.toast.asked", { name: customerName.value }));
  } catch (error) {
    const parsed = parseApiError(error);
    if (parsed.status && parsed.status < 500) {
      toast.error(t("admin.reconciliation.toast.stale"));
      await mutations.refresh();
    } else toast.error(t("admin.reconciliation.toast.failed"));
  } finally {
    mutations.requestDetails.reset();
  }
}

const message = (field: string) => {
  const code = errors.value[field];
  if (!code) return "";
  const key = `admin.reconciliation.form.errors.${errorKey(code)}`;
  return t(te(key) ? key : "admin.reconciliation.form.errors.invalid");
};
</script>

<template>
  <form class="grid gap-4" novalidate data-slot="case-form" @submit.prevent="submit">
    <h3 class="text-base font-semibold">{{ t("admin.reconciliation.form.title") }}</h3>

    <fieldset class="grid gap-2" :aria-describedby="errors.resolution ? 'case-resolution-error' : undefined">
      <legend class="mb-1 text-sm font-medium">{{ t("admin.reconciliation.form.resolution") }}</legend>
      <label v-for="choice in choices" :key="choice" class="flex items-start gap-2 text-sm" :class="choice === 'manual_return' && !destination ? 'text-muted-foreground' : undefined">
        <input v-model="resolution" type="radio" name="case-resolution" :value="choice" class="accent-primary mt-0.5 size-4" :disabled="choice === 'manual_return' && !destination" :data-resolution="choice" >
        <span class="grid gap-0.5">
          <span class="font-medium">{{ t(`admin.reconciliation.form.choices.${choice === "wallet_credit" ? "walletCredit" : choice === "manual_return" ? "manualReturn" : "noFunds"}.label`) }}</span>
          <span class="text-muted-foreground text-xs">{{ t(`admin.reconciliation.form.choices.${choice === "wallet_credit" ? "walletCredit" : choice === "manual_return" ? "manualReturn" : "noFunds"}.hint`) }}</span>
        </span>
      </label>
      <p v-if="errors.resolution" id="case-resolution-error" class="text-destructive text-sm" role="alert">{{ message("resolution") }}</p>
    </fieldset>

    <section v-if="isOrder" class="grid gap-2 rounded-md border p-3" data-slot="case-return-details">
      <h4 class="text-sm font-medium">{{ t("admin.reconciliation.form.returnDetails.title") }}</h4>
      <template v-if="destination">
        <AdminReconciliationDestination :case-id="detail.id" :destination="destination" :can-reveal="detail.canReveal" @stale="mutations.refresh()" />
      </template>
      <p v-else-if="asked" class="text-muted-foreground text-sm" data-slot="case-details-waiting">{{ t("admin.reconciliation.form.returnDetails.waiting") }}</p>
      <template v-else>
        <p class="text-muted-foreground text-sm">{{ t("admin.reconciliation.form.returnDetails.intro") }}</p>
        <div class="flex"><Button type="button" variant="outline" size="sm" data-slot="case-ask-details" :loading="mutations.requestDetails.isPending.value" :disabled="pending" @click="askForDetails">{{ t("admin.reconciliation.form.returnDetails.ask") }}</Button></div>
      </template>
    </section>

    <div v-if="needsAmount" class="grid gap-1.5">
      <Label for="case-amount">{{ t("admin.reconciliation.form.amount") }}</Label>
      <Input id="case-amount" v-model="amountText" dir="ltr" inputmode="numeric" autocomplete="off" :aria-invalid="Boolean(errors.confirmedAmountToman)" :aria-describedby="errors.confirmedAmountToman ? 'case-amount-error' : 'case-amount-hint'" />
      <p id="case-amount-hint" class="text-muted-foreground text-xs">{{ t("admin.reconciliation.form.amountHint", { amount: money(detail.expectedAmountToman) }) }}</p>
      <p v-if="errors.confirmedAmountToman" id="case-amount-error" class="text-destructive text-sm" role="alert">{{ message("confirmedAmountToman") }}</p>
    </div>
    <div v-if="needsAmount && differs" class="grid gap-1.5">
      <Label for="case-mismatch">{{ t("admin.reconciliation.form.mismatch") }}</Label>
      <Textarea id="case-mismatch" v-model="mismatch" rows="2" :maxlength="RESOLUTION_REASON_MAX" :aria-invalid="Boolean(errors.amountMismatchReason)" :aria-describedby="errors.amountMismatchReason ? 'case-mismatch-error' : undefined" />
      <p v-if="errors.amountMismatchReason" id="case-mismatch-error" class="text-destructive text-sm" role="alert">{{ message("amountMismatchReason") }}</p>
    </div>

    <template v-if="resolution === 'manual_return'">
      <div class="grid gap-1.5">
        <Label for="case-transfer-reference">{{ t("admin.reconciliation.form.transferReference") }}</Label>
        <Input id="case-transfer-reference" v-model="transferReference" dir="ltr" autocomplete="off" :maxlength="TRANSFER_REFERENCE_MAX" :aria-invalid="Boolean(errors.externalReference)" :aria-describedby="errors.externalReference ? 'case-transfer-reference-error' : undefined" />
        <p v-if="errors.externalReference" id="case-transfer-reference-error" class="text-destructive text-sm" role="alert">{{ message("externalReference") }}</p>
      </div>
      <div class="grid gap-1.5" role="group" aria-labelledby="case-transfer-date-label">
        <span id="case-transfer-date-label" class="text-sm font-medium">{{ t("admin.reconciliation.form.transferDate") }}</span>
        <AdminDayInput v-model="day" :label="t('admin.reconciliation.form.transferDate')" :placeholder="t('admin.reconciliation.form.datePlaceholder')" :clear-label="t('admin.reconciliation.form.dateClear')" />
        <p v-if="errors.transferredOn" class="text-destructive text-sm" role="alert" data-slot="case-date-error">{{ message("transferredOn") }}</p>
      </div>
    </template>

    <div class="grid gap-1.5">
      <Label for="case-evidence">{{ t("admin.reconciliation.form.evidence") }}</Label>
      <Input id="case-evidence" v-model="evidence" dir="ltr" autocomplete="off" :maxlength="EVIDENCE_MAX" :aria-invalid="Boolean(errors.evidenceReference)" :aria-describedby="errors.evidenceReference ? 'case-evidence-error' : 'case-evidence-hint'" />
      <p id="case-evidence-hint" class="text-muted-foreground text-xs">{{ t("admin.reconciliation.form.evidenceHint") }}</p>
      <p v-if="errors.evidenceReference" id="case-evidence-error" class="text-destructive text-sm" role="alert">{{ message("evidenceReference") }}</p>
    </div>
    <div class="grid gap-1.5">
      <Label for="case-reason">{{ t("admin.reconciliation.form.reason") }}</Label>
      <Textarea id="case-reason" v-model="reason" rows="3" :maxlength="RESOLUTION_REASON_MAX" :aria-invalid="Boolean(errors.reason)" :aria-describedby="errors.reason ? 'case-reason-error' : 'case-reason-hint'" />
      <p id="case-reason-hint" class="text-muted-foreground text-xs">{{ t("admin.reconciliation.form.reasonHint") }}</p>
      <p v-if="errors.reason" id="case-reason-error" class="text-destructive text-sm" role="alert">{{ message("reason") }}</p>
    </div>

    <div class="flex"><Button type="submit" data-slot="case-submit" :loading="mutations.resolve.isPending.value" :disabled="pending">{{ t("admin.reconciliation.form.submit") }}</Button></div>

    <AlertDialog v-model:open="confirmOpen">
      <AlertDialogContent data-slot="case-credit-confirm">
        <AlertDialogHeader>
          <AlertDialogTitle>{{ t("admin.reconciliation.form.creditConfirm.title") }}</AlertDialogTitle>
          <AlertDialogDescription>{{ t("admin.reconciliation.form.creditConfirm.description", { amount: Number.isFinite(amount) ? money(amount) : num(0), name: customerName }) }}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel :disabled="mutations.resolve.isPending.value">{{ t("admin.reconciliation.form.creditConfirm.cancel") }}</AlertDialogCancel>
          <AlertDialogAction :disabled="mutations.resolve.isPending.value" @click.prevent="send">{{ t("admin.reconciliation.form.creditConfirm.confirm") }}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </form>
</template>
