<script setup lang="ts">
import { toast } from "vue-sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { InputGroup, InputGroupAddon } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import AdminPriceInput from "~/components/admin/AdminPriceInput.vue";
import { availableTomanOf, useAdjustWallet } from "~/composables/admin/useAdminWallets";
import { ADJUSTMENT_MAX_TOMAN, ADJUSTMENT_MIN_TOMAN, ADJUSTMENT_REASON_MAX, ADJUSTMENT_REASON_MIN, type AdminWalletDetail } from "~~/shared/schemas/admin-wallets";
import { parseApiError } from "~~/shared/utils/api-error-client";
import { formatPhoneForDisplay, isolateLtr, toLocaleDigits } from "~~/shared/utils/locale-digits";
import { formatToman } from "~~/shared/utils/mega-menu";

// The two-step wallet adjustment (admin-wallets spec "Wallet adjustment"). Step one collects the
// direction, a positive whole-Toman amount and the customer-facing reason; step two shows the result
// (balance and Spendable before and after) and posts only on Confirm. Each opening gets a fresh
// `requestId`, so a double submit is one adjustment. A failed request keeps the input.
const props = defineProps<{ wallet: AdminWalletDetail }>();
const open = defineModel<boolean>("open", { required: true });

const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const adjust = useAdjustWallet();

const step = ref<"edit" | "confirm">("edit");
const direction = ref<"credit" | "debit">("credit");
const amount = ref("");
const reason = ref("");
const requestId = ref("");
const errors = ref<{ amount?: string; reason?: string }>({});

// Each opening starts from nothing, with a fresh request id.
watch(open, (isOpen) => {
  if (!isOpen) return;
  step.value = "edit";
  direction.value = "credit";
  amount.value = "";
  reason.value = "";
  errors.value = {};
  requestId.value = crypto.randomUUID();
});

const money = (value: number) => t("admin.wallets.amount", { amount: formatToman(value, digits.value) });
const amountToman = computed(() => (amount.value ? Number(amount.value) : 0));
const trimmedReason = computed(() => reason.value.trim());
const signed = computed(() => (direction.value === "credit" ? amountToman.value : -amountToman.value));
const name = computed(() => [props.wallet.user.givenName, props.wallet.user.familyName].filter(Boolean).join(" ") || t("admin.wallets.noName"));
// Isolated: it is interpolated into the summary sentence, where RTL would reverse its digit groups.
const phone = computed(() => isolateLtr(formatPhoneForDisplay(props.wallet.user.phoneE164, digits.value)));
const after = computed(() => ({ balance: props.wallet.postedBalanceToman + signed.value, spendable: props.wallet.availableToman + signed.value }));
const reasonCounter = computed(() => t("admin.wallets.adjust.counter", { count: toLocaleDigits(String(reason.value.length), digits.value), max: toLocaleDigits(String(ADJUSTMENT_REASON_MAX), digits.value) }));
const insufficient = (available: number) => t("admin.wallets.adjust.errors.insufficient", { amount: formatToman(available, digits.value) });

function validate(): boolean {
  const next: { amount?: string; reason?: string } = {};
  if (amountToman.value < ADJUSTMENT_MIN_TOMAN || amountToman.value > ADJUSTMENT_MAX_TOMAN) {
    next.amount = t("admin.wallets.adjust.errors.amountRange", { max: formatToman(ADJUSTMENT_MAX_TOMAN, digits.value) });
  } else if (direction.value === "debit" && amountToman.value > props.wallet.availableToman) {
    next.amount = insufficient(props.wallet.availableToman);
  }
  if (trimmedReason.value.length < ADJUSTMENT_REASON_MIN) next.reason = t("admin.wallets.adjust.errors.reasonTooShort", { min: toLocaleDigits(String(ADJUSTMENT_REASON_MIN), digits.value) });
  else if (trimmedReason.value.length > ADJUSTMENT_REASON_MAX) next.reason = t("admin.wallets.adjust.errors.reasonTooLong");
  errors.value = next;
  return Object.keys(next).length === 0;
}
const toConfirm = () => {
  if (validate()) step.value = "confirm";
};
// Editing a field clears its own error.
watch(amount, () => (errors.value = { ...errors.value, amount: undefined }));
watch(reason, () => (errors.value = { ...errors.value, reason: undefined }));
watch(direction, () => (errors.value = { ...errors.value, amount: undefined }));

async function confirm() {
  if (adjust.isPending.value) return;
  try {
    await adjust.mutateAsync({ userId: props.wallet.user.id, body: { direction: direction.value, amountToman: amountToman.value, reason: trimmedReason.value, requestId: requestId.value } });
    toast.success(t("admin.wallets.adjust.toast.done"));
    open.value = false;
  } catch (error) {
    const parsed = parseApiError(error);
    const available = availableTomanOf(error);
    if (parsed.status === 422 && parsed.code === "insufficient_funds") {
      // Spendable has changed since the page loaded: back to the amount, with the figure to use.
      errors.value = { amount: insufficient(available ?? 0) };
      step.value = "edit";
    } else if (parsed.status !== 401 && parsed.status !== 403) toast.error(t("admin.wallets.adjust.toast.failed"));
  }
}

// A request in flight cannot be dismissed.
const onOpenChange = (value: boolean) => {
  if (!value && adjust.isPending.value) return;
  open.value = value;
};
</script>

<template>
  <Dialog :open="open" @update:open="onOpenChange">
    <DialogContent class="sm:max-w-md" data-slot="wallet-adjust-dialog">
      <DialogHeader>
        <DialogTitle>{{ t("admin.wallets.adjust.title") }}</DialogTitle>
        <DialogDescription>{{ step === "edit" ? t("admin.wallets.adjust.description", { name }) : t("admin.wallets.adjust.confirmDescription") }}</DialogDescription>
      </DialogHeader>

      <form v-if="step === 'edit'" class="grid gap-4" novalidate data-step="edit" @submit.prevent="toConfirm">
        <fieldset class="grid gap-2">
          <legend class="text-sm leading-none font-medium">{{ t("admin.wallets.adjust.direction") }}</legend>
          <div class="grid grid-cols-2 gap-2">
            <label v-for="option in (['credit', 'debit'] as const)" :key="option" class="has-checked:border-primary has-checked:bg-muted has-focus-visible:ring-ring/50 flex cursor-pointer items-center gap-2 rounded-md border p-2.5 text-sm has-focus-visible:ring-3">
              <input v-model="direction" type="radio" name="wallet-adjust-direction" :value="option" class="accent-primary size-4" />
              {{ t(`admin.wallets.adjust.${option}`) }}
            </label>
          </div>
        </fieldset>

        <div class="grid gap-1.5">
          <Label for="wallet-adjust-amount">{{ t("admin.wallets.adjust.amountLabel") }}</Label>
          <InputGroup>
            <AdminPriceInput id="wallet-adjust-amount" v-model="amount" placeholder="0" :aria-invalid="Boolean(errors.amount)" :aria-describedby="errors.amount ? 'wallet-adjust-amount-error' : undefined" />
            <InputGroupAddon align="inline-end">{{ t("profile.wallet.unit") }}</InputGroupAddon>
          </InputGroup>
          <p v-if="errors.amount" id="wallet-adjust-amount-error" class="text-destructive text-sm" role="alert">{{ errors.amount }}</p>
        </div>

        <div class="grid gap-1.5">
          <Label for="wallet-adjust-reason">{{ t("admin.wallets.adjust.reasonLabel") }}</Label>
          <Textarea
            id="wallet-adjust-reason"
            v-model="reason"
            rows="3"
            :maxlength="ADJUSTMENT_REASON_MAX"
            :aria-invalid="Boolean(errors.reason)"
            :aria-describedby="`wallet-adjust-reason-help${errors.reason ? ' wallet-adjust-reason-error' : ''}`"
          />
          <div class="flex items-start justify-between gap-2 text-sm">
            <div class="grid gap-1">
              <p id="wallet-adjust-reason-help" class="text-muted-foreground">{{ t("admin.wallets.adjust.reasonHelp") }}</p>
              <p v-if="errors.reason" id="wallet-adjust-reason-error" class="text-destructive" role="alert">{{ errors.reason }}</p>
            </div>
            <span class="text-muted-foreground shrink-0 tabular-nums" data-slot="reason-counter">{{ reasonCounter }}</span>
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" @click="open = false">{{ t("admin.wallets.adjust.cancel") }}</Button>
          <Button type="submit">{{ t("admin.wallets.adjust.review") }}</Button>
        </DialogFooter>
      </form>

      <div v-else class="grid gap-4" data-step="confirm">
        <p class="text-sm font-medium" data-slot="adjust-summary">
          {{ t(`admin.wallets.adjust.summary.${direction}`, { amount: formatToman(amountToman, digits), name, phone }) }}
        </p>
        <dl class="grid gap-3 text-sm">
          <div class="grid gap-0.5">
            <dt class="text-muted-foreground text-xs">{{ t("admin.wallets.adjust.rows.balance") }}</dt>
            <dd data-slot="adjust-balance">{{ t("admin.wallets.adjust.change", { before: money(wallet.postedBalanceToman), after: money(after.balance) }) }}</dd>
          </div>
          <div class="grid gap-0.5">
            <dt class="text-muted-foreground text-xs">{{ t("admin.wallets.adjust.rows.spendable") }}</dt>
            <dd data-slot="adjust-spendable">{{ t("admin.wallets.adjust.change", { before: money(wallet.availableToman), after: money(after.spendable) }) }}</dd>
          </div>
          <div class="grid gap-0.5">
            <dt class="text-muted-foreground text-xs">{{ t("admin.wallets.adjust.rows.reason") }}</dt>
            <dd class="break-words whitespace-pre-wrap" data-slot="adjust-reason">{{ trimmedReason }}</dd>
          </div>
        </dl>
        <DialogFooter>
          <Button type="button" variant="outline" :disabled="adjust.isPending.value" @click="step = 'edit'">{{ t("admin.wallets.adjust.back") }}</Button>
          <Button type="button" :loading="adjust.isPending.value" @click="confirm">{{ t("admin.wallets.adjust.confirm") }}</Button>
        </DialogFooter>
      </div>
    </DialogContent>
  </Dialog>
</template>
