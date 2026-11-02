<script setup lang="ts">
// One posted ledger entry (Figma `Wallet transaction` 116:406; wallet spec "Wallet transaction
// history is auditable"): its type, the date and time in the business time zone (Jalali in fa), the
// reference where there is one (the order number, or an adjustment's written reason, never who made
// it) and the signed amount with its direction as text and colour. An order row's reference links to
// the order dialog. Holds are not entries.
import { IconTrendingDown, IconTrendingUp } from "@tabler/icons-vue";
import type { WalletTransaction } from "~~/shared/schemas/wallet";
import { formatDateTime } from "~~/shared/utils/format-date";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { signedAmount, walletTypeKey } from "~~/shared/utils/wallet";

const props = defineProps<{ transaction: WalletTransaction }>();
const { t, locale } = useI18n();
const routes = useShopRoutes();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));

const amount = computed(() =>
  signedAmount(props.transaction.amountToman, digits.value),
);
const isDecrease = computed(() => amount.value.direction === "decrease");
const tone = computed(() =>
  isDecrease.value ? "text-shop-destructive" : "text-shop-success-ink",
);
const reference = computed(() => {
  if (props.transaction.orderNumber !== null)
    return t("profile.wallet.transactions.order", {
      number: toLocaleDigits(
        String(props.transaction.orderNumber),
        digits.value,
      ),
    });
  return props.transaction.reason;
});
</script>

<template>
  <li
    data-slot="wallet-transaction"
    :data-type="transaction.type"
    :data-direction="amount.direction"
    class="flex items-start justify-between gap-4 px-6 py-4"
  >
    <div class="flex min-w-0 flex-col gap-0.5">
      <p data-slot="transaction-type" class="text-shop-ink text-sm font-medium">
        {{ t(`profile.wallet.types.${walletTypeKey(transaction.type)}`) }}
      </p>
      <p
        data-slot="transaction-direction"
        class="flex items-center gap-1 text-xs"
        :class="tone"
      >
        <component
          :is="isDecrease ? IconTrendingDown : IconTrendingUp"
          data-slot="transaction-icon"
          aria-hidden="true"
          :size="14"
        />
        {{ t(`profile.wallet.transactions.${amount.direction}`) }}
      </p>
      <p class="text-shop-muted text-xs">
        <time data-slot="transaction-time" :datetime="transaction.createdAt">{{
          formatDateTime(transaction.createdAt, digits)
        }}</time>
        <template v-if="reference">
          ·
          <NuxtLink
            v-if="transaction.orderId"
            :to="routes.order(transaction.orderId)"
            data-slot="transaction-reference"
            class="focus-visible:ring-shop-ring rounded-sm underline outline-none focus-visible:ring-2"
            >{{ reference }}</NuxtLink
          >
          <span v-else data-slot="transaction-reference">{{
            reference
          }}</span></template
        >
      </p>
    </div>
    <p
      data-slot="transaction-amount"
      class="shrink-0 text-lg font-medium"
      :class="tone"
    >
      <bdi dir="ltr">{{ amount.sign }}{{ amount.digits }}</bdi>
      <span class="text-shop-muted px-1 text-xs font-normal">
        {{ t("profile.wallet.unit") }}</span
      >
    </p>
  </li>
</template>
