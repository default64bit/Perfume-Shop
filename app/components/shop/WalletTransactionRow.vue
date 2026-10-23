<script setup lang="ts">
// One posted ledger entry (Figma `Wallet transaction` 116:406; wallet spec "Wallet transaction
// history is auditable"): its type, the date and time in the business time zone (Jalali in fa), the
// reference where there is one (the order number, or an adjustment's written reason, never who made
// it) and the signed amount with its direction as text and colour. Holds are not entries.
import type { WalletTransaction } from "~~/shared/schemas/wallet";
import { formatDateTime } from "~~/shared/utils/format-date";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { signedAmount, walletTypeKey } from "~~/shared/utils/wallet";

const props = defineProps<{ transaction: WalletTransaction }>();
const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));

const amount = computed(() => signedAmount(props.transaction.amountToman, digits.value));
const reference = computed(() => {
  if (props.transaction.orderNumber !== null) return t("profile.wallet.transactions.order", { number: toLocaleDigits(String(props.transaction.orderNumber), digits.value) });
  return props.transaction.reason;
});
</script>

<template>
  <li data-slot="wallet-transaction" :data-type="transaction.type" :data-direction="amount.direction" class="flex items-start justify-between gap-4 px-6 py-4">
    <div class="flex min-w-0 flex-col gap-0.5">
      <p data-slot="transaction-type" class="text-shop-ink text-sm font-medium">{{ t(`profile.wallet.types.${walletTypeKey(transaction.type)}`) }}</p>
      <p data-slot="transaction-direction" class="text-xs" :class="amount.direction === 'decrease' ? 'text-shop-destructive' : 'text-shop-muted'">
        {{ t(`profile.wallet.transactions.${amount.direction}`) }}
      </p>
      <p class="text-shop-muted text-xs">
        <time data-slot="transaction-time" :datetime="transaction.createdAt">{{ formatDateTime(transaction.createdAt, digits) }}</time>
        <template v-if="reference"> · <span data-slot="transaction-reference">{{ reference }}</span></template>
      </p>
    </div>
    <p data-slot="transaction-amount" class="text-shop-ink shrink-0 text-sm font-medium" :class="amount.direction === 'decrease' ? 'text-shop-destructive' : ''">
      <bdi dir="ltr">{{ amount.sign }}{{ amount.digits }}</bdi>
      <span class="text-shop-muted text-xs font-normal"> {{ t("profile.wallet.unit") }}</span>
    </p>
  </li>
</template>
