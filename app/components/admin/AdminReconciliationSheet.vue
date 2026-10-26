<script setup lang="ts">
import { toast } from "vue-sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import AdminOrderStateBadge from "~/components/admin/AdminOrderStateBadge.vue";
import AdminReconciliationResolveForm from "~/components/admin/AdminReconciliationResolveForm.vue";
import AdminReconciliationTypeBadge from "~/components/admin/AdminReconciliationTypeBadge.vue";
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";
import type { OrderState } from "~~/shared/constants/database-enums";
import type { ReconciliationCaseDetail } from "~~/shared/schemas/admin-reconciliation";

// The case Sheet (admin-payment-reconciliation spec "Case Sheet"), from the inline-end side and deep-linked with
// `case=<id>`: a plain-language explanation of the case type, the expected amount, the authority and the provider
// reference, the attempt's times, the subject and its state, the other cases on the same payment, and the resolution
// form or the recorded resolution. The page owns the open state through the URL and passes the case once it has it.
const props = defineProps<{
  open: boolean;
  detail: ReconciliationCaseDetail | null;
  loading: boolean;
  /** The deep-linked id has no case (404). */
  missing: boolean;
  failed: boolean;
  /** The admin may open the order and wallet pages the subject links to. */
  canOpenOrders: boolean;
  canOpenWallets: boolean;
}>();
const emit = defineEmits<{ close: []; retry: []; open: [caseId: string]; "close-auto-focus": [event: Event] }>();
const { t, te, money, num, date, dateTime, phone, localePath } = useAdminOrderFormat();

const dash = computed(() => t("admin.reconciliation.sheet.none"));
const at = (iso: string | null) => (iso ? dateTime(iso) : dash.value);
const camel = (value: string) => value.replace(/_(\w)/g, (_, c: string) => c.toUpperCase());
const customer = computed(() => (props.detail ? props.detail.customer.name || t("admin.reconciliation.sheet.noName") : ""));
const description = computed(() => (props.detail ? t("admin.reconciliation.sheet.description", { type: t(`admin.reconciliation.types.${camel(props.detail.reason)}`), amount: money(props.detail.expectedAmountToman) }) : t("admin.reconciliation.sheet.title")));
const subjectState = computed(() => {
  const subject = props.detail?.subject;
  if (!subject) return "";
  if (subject.kind === "order") return subject.state;
  const key = `admin.reconciliation.topupStates.${subject.state}`;
  return te(key) ? t(key) : subject.state;
});
const resolutionLabel = (resolution: string) => t(`admin.reconciliation.resolutions.${camel(resolution)}`);
const attemptStatus = computed(() => {
  const status = props.detail?.attempt.status;
  if (!status) return dash.value;
  const key = `admin.reconciliation.sheet.attemptStatus.${status}`;
  return te(key) ? t(key) : status;
});

const copied = ref(false);
let copiedTimer: ReturnType<typeof setTimeout> | undefined;
async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    copied.value = true;
    clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => (copied.value = false), 2000);
  } catch {
    toast.error(t("admin.reconciliation.sheet.copyFailed"));
  }
}
onBeforeUnmount(() => clearTimeout(copiedTimer));
</script>

<template>
  <Sheet :open="open" @update:open="(value: boolean) => !value && emit('close')">
    <SheetContent class="overflow-y-auto data-[side=end]:w-full data-[side=end]:sm:max-w-lg" data-slot="case-sheet" @close-auto-focus="(event: Event) => emit('close-auto-focus', event)">
      <SheetHeader>
        <SheetTitle>{{ t("admin.reconciliation.sheet.title") }}</SheetTitle>
        <SheetDescription>{{ description }}</SheetDescription>
      </SheetHeader>

      <div v-if="loading" class="grid gap-3 px-4" aria-busy="true" data-slot="case-loading">
        <Skeleton class="h-6 w-2/3" />
        <Skeleton class="h-24 w-full" />
        <Skeleton class="h-6 w-1/2" />
      </div>
      <p v-else-if="missing" class="px-4 text-sm font-medium" role="status" data-slot="case-missing">{{ t("admin.reconciliation.sheet.missing") }}</p>
      <div v-else-if="failed" role="alert" class="mx-4 flex flex-col items-start gap-3 rounded-lg border p-4">
        <p class="text-sm font-medium">{{ t("admin.reconciliation.sheet.loadError") }}</p>
        <Button type="button" variant="outline" size="sm" @click="emit('retry')">{{ t("admin.shell.retry") }}</Button>
      </div>

      <div v-else-if="detail" class="grid gap-5 px-4 pb-6 text-sm" data-slot="case-details" :data-status="detail.status">
        <div class="grid gap-2">
          <div class="flex flex-wrap items-center gap-2">
            <AdminReconciliationTypeBadge :reason="detail.reason" />
            <Badge variant="outline">{{ t(`admin.reconciliation.sheet.status.${detail.status}`) }}</Badge>
          </div>
          <p data-slot="case-explanation">{{ t(`admin.reconciliation.sheet.explanation.${camel(detail.reason)}`) }}</p>
        </div>

        <dl class="grid gap-3" data-slot="case-facts">
          <div class="grid gap-0.5">
            <dt class="text-muted-foreground text-xs">{{ t("admin.reconciliation.sheet.expected") }}</dt>
            <dd class="text-base font-semibold tabular-nums" data-slot="case-expected">{{ money(detail.expectedAmountToman) }}</dd>
          </div>
          <div class="grid gap-0.5">
            <dt class="text-muted-foreground text-xs">{{ t("admin.reconciliation.sheet.authority") }}</dt>
            <dd class="flex flex-wrap items-center gap-2">
              <template v-if="detail.authority">
                <code dir="ltr" class="font-mono text-xs break-all" data-slot="case-authority">{{ detail.authority }}</code>
                <Button type="button" variant="outline" size="xs" data-slot="case-copy-authority" @click="copy(detail.authority)">{{ copied ? t("admin.reconciliation.sheet.copied") : t("admin.reconciliation.sheet.copy") }}</Button>
              </template>
              <template v-else>{{ dash }}</template>
            </dd>
          </div>
          <div class="grid gap-0.5">
            <dt class="text-muted-foreground text-xs">{{ t("admin.reconciliation.sheet.refId") }}</dt>
            <dd dir="ltr" class="justify-self-start font-mono text-xs" data-slot="case-ref-id">{{ detail.attempt.providerReference ?? dash }}</dd>
          </div>
          <div class="grid gap-0.5">
            <dt class="text-muted-foreground text-xs">{{ t("admin.reconciliation.sheet.attempt") }}</dt>
            <dd>
              <ul class="grid gap-0.5" data-slot="case-attempt">
                <li><span class="text-muted-foreground">{{ t("admin.reconciliation.sheet.redirected") }}:</span> {{ at(detail.attempt.redirectedAt) }}</li>
                <li><span class="text-muted-foreground">{{ t("admin.reconciliation.sheet.callback") }}:</span> {{ at(detail.attempt.callbackReceivedAt) }}</li>
                <li><span class="text-muted-foreground">{{ t("admin.reconciliation.sheet.verification") }}:</span> {{ at(detail.attempt.verificationStartedAt) }}</li>
                <li><span class="text-muted-foreground">{{ t("admin.reconciliation.sheet.outcome") }}:</span> {{ attemptStatus }}<template v-if="detail.attempt.safeResponseCode"> ({{ detail.attempt.safeResponseCode }})</template><template v-if="detail.attempt.verifiedAt"> · {{ at(detail.attempt.verifiedAt) }}</template></li>
              </ul>
            </dd>
          </div>
          <div class="grid gap-0.5">
            <dt class="text-muted-foreground text-xs">{{ t("admin.reconciliation.sheet.opened") }}</dt>
            <dd>{{ at(detail.openedAt) }}</dd>
          </div>
        </dl>

        <section class="grid gap-2 rounded-md border p-3" data-slot="case-subject">
          <h3 class="text-sm font-medium">{{ t("admin.reconciliation.sheet.subject") }}</h3>
          <div class="flex flex-wrap items-center gap-2">
            <template v-if="detail.subject.kind === 'order'">
              <NuxtLink v-if="canOpenOrders" :to="localePath(`/admin/orders/${detail.subject.orderId}`)" class="font-medium underline-offset-4 hover:underline" data-slot="case-subject-link">{{ t("admin.reconciliation.subject.order", { number: num(detail.subject.orderNumber) }) }}</NuxtLink>
              <span v-else class="font-medium">{{ t("admin.reconciliation.subject.order", { number: num(detail.subject.orderNumber) }) }}</span>
              <AdminOrderStateBadge :state="(detail.subject.state as OrderState)" />
              <span class="text-muted-foreground tabular-nums">{{ money(detail.subject.payableTotalToman) }}</span>
            </template>
            <template v-else>
              <NuxtLink v-if="canOpenWallets" :to="localePath(`/admin/wallets/${detail.customer.userId}`)" class="font-medium underline-offset-4 hover:underline" data-slot="case-subject-link">{{ t("admin.reconciliation.subject.topup") }}</NuxtLink>
              <span v-else class="font-medium">{{ t("admin.reconciliation.subject.topup") }}</span>
              <Badge variant="outline">{{ subjectState }}</Badge>
              <span class="text-muted-foreground tabular-nums">{{ money(detail.subject.amountToman) }}</span>
            </template>
          </div>
          <p class="text-muted-foreground">
            <span class="text-foreground font-medium">{{ customer }}</span>
            <span dir="ltr"> · {{ phone(detail.customer.phone) }}</span>
          </p>
        </section>

        <section v-if="detail.otherCases.length" class="grid gap-2" data-slot="case-others">
          <h3 class="text-sm font-medium">{{ t("admin.reconciliation.sheet.others") }}</h3>
          <ul class="grid gap-1">
            <li v-for="other in detail.otherCases" :key="other.id" class="flex flex-wrap items-center gap-2">
              <button type="button" class="font-medium underline-offset-4 hover:underline" :data-other-case="other.id" @click="emit('open', other.id)">{{ t(`admin.reconciliation.types.${camel(other.reason)}`) }}</button>
              <Badge variant="outline">{{ t(`admin.reconciliation.sheet.status.${other.status}`) }}</Badge>
            </li>
          </ul>
        </section>

        <section v-if="detail.status === 'resolved' && detail.resolution" class="grid gap-3 rounded-md border p-3" data-slot="case-recorded">
          <h3 class="text-base font-semibold">{{ resolutionLabel(detail.resolution.resolution) }}</h3>
          <dl class="grid gap-2">
            <div class="grid gap-0.5"><dt class="text-muted-foreground text-xs">{{ t("admin.reconciliation.sheet.resolvedBy") }}</dt><dd>{{ detail.resolution.resolvedByName ?? dash }} · {{ at(detail.resolution.resolvedAt) }}</dd></div>
            <div v-if="detail.resolution.confirmedAmountToman !== null" class="grid gap-0.5"><dt class="text-muted-foreground text-xs">{{ t("admin.reconciliation.sheet.confirmed") }}</dt><dd class="tabular-nums">{{ money(detail.resolution.confirmedAmountToman) }}</dd></div>
            <div v-if="detail.resolution.amountMismatchReason" class="grid gap-0.5"><dt class="text-muted-foreground text-xs">{{ t("admin.reconciliation.sheet.mismatch") }}</dt><dd class="whitespace-pre-line">{{ detail.resolution.amountMismatchReason }}</dd></div>
            <div v-if="detail.resolution.externalReference" class="grid gap-0.5"><dt class="text-muted-foreground text-xs">{{ t("admin.reconciliation.sheet.transferReference") }}</dt><dd dir="ltr" class="justify-self-start font-mono text-xs">{{ detail.resolution.externalReference }}</dd></div>
            <div v-if="detail.resolution.transferredOn" class="grid gap-0.5"><dt class="text-muted-foreground text-xs">{{ t("admin.reconciliation.sheet.transferDate") }}</dt><dd>{{ date(`${detail.resolution.transferredOn}T12:00:00Z`) }}</dd></div>
            <div class="grid gap-0.5"><dt class="text-muted-foreground text-xs">{{ t("admin.reconciliation.sheet.evidence") }}</dt><dd dir="ltr" class="justify-self-start font-mono text-xs break-all">{{ detail.resolution.evidenceReference }}</dd></div>
            <div class="grid gap-0.5"><dt class="text-muted-foreground text-xs">{{ t("admin.reconciliation.sheet.reason") }}</dt><dd class="whitespace-pre-line">{{ detail.resolution.reason }}</dd></div>
          </dl>
        </section>

        <p v-else-if="detail.subject.live" class="bg-muted/50 rounded-md p-3" role="note" data-slot="case-live">
          {{ t(`admin.reconciliation.sheet.live.${detail.subject.kind}`, { deadline: detail.subject.deadlineAt ? dateTime(detail.subject.deadlineAt) : dash }) }}
        </p>
        <p v-else-if="detail.ownCase" class="bg-muted/50 rounded-md p-3" role="note" data-slot="case-own">{{ t("admin.reconciliation.sheet.own") }}</p>
        <p v-else-if="!detail.canResolve" class="bg-muted/50 rounded-md p-3" role="note" data-slot="case-view-only">{{ t("admin.reconciliation.sheet.viewOnly") }}</p>
        <AdminReconciliationResolveForm v-else :detail="detail" />
      </div>
    </SheetContent>
  </Sheet>
</template>
