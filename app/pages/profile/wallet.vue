<script setup lang="ts">
// Wallet (`/profile/wallet`): the balance card, the pending top-ups (read-only here) and the
// transaction history. The balance and the history are separate queries, each with its own skeleton
// and inline Retry, so one failing never blanks the other or the shell (profile spec, wallet spec).
// Both refetch when the page opens and when the window regains focus, and neither polls. Add balance
// opens the top-up dialog; coming back from the bank (`?topup=<id>`) shows the server's outcome once.
import { formatToman } from "~~/shared/utils/mega-menu";

const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const balance = useWallet();
const history = useWalletTransactions();
const addBalanceOpen = ref(false);
const topupReturn = useTopupReturn();
const limits = computed(() => balance.wallet.value?.topupLimits ?? { minToman: 1000, maxToman: 100_000_000 });
const historyId = useId();
const zero = computed(() => t("profile.wallet.amount", { amount: formatToman(0, digits.value) }));
</script>

<template>
  <ProfileSection section="wallet">
    <div class="flex flex-col gap-8">
      <WalletTopupNotice v-if="topupReturn.notice.value" :notice="topupReturn.notice.value" @dismiss="topupReturn.dismiss()" />
      <div data-slot="wallet-balance-region">
        <template v-if="balance.isPending.value">
          <p class="sr-only" role="status">{{ t("profile.wallet.loadingBalance") }}</p>
          <WalletBalanceSkeleton />
        </template>
        <InlineRetry v-else-if="balance.isError.value" :message="t('profile.wallet.errors.balance')" @retry="balance.retry()" />
        <WalletBalanceCard v-else-if="balance.wallet.value" :wallet="balance.wallet.value" @add-balance="addBalanceOpen = true" />
      </div>

      <WalletPendingPayments v-if="balance.wallet.value" :topups="balance.wallet.value.pendingTopups" />

      <section data-slot="wallet-history" :aria-labelledby="historyId" class="flex flex-col gap-3">
        <h2 :id="historyId" class="text-shop-ink text-lg leading-snug font-semibold">{{ t("profile.wallet.transactions.title") }}</h2>
        <template v-if="history.isPending.value">
          <p class="sr-only" role="status">{{ t("profile.wallet.loadingHistory") }}</p>
          <WalletHistorySkeleton />
        </template>
        <InlineRetry v-else-if="history.isError.value" :message="t('profile.wallet.errors.history')" @retry="history.retry()" />
        <template v-else-if="history.hasData.value">
          <div v-if="history.items.value.length === 0" class="bg-shop-surface border-shop-line rounded-shop-panel border py-10">
            <EmptyState kind="wallet" :title="zero" :description="t('profile.wallet.transactions.emptyDescription')" />
          </div>
          <template v-else>
            <ul data-slot="wallet-transactions" class="bg-shop-surface border-shop-line rounded-shop-panel divide-shop-line divide-y border">
              <WalletTransactionRow v-for="transaction in history.items.value" :key="transaction.id" :transaction="transaction" />
            </ul>
            <InlineRetry v-if="history.isMoreError.value" :message="t('profile.wallet.transactions.moreFailed')" @retry="history.hasNextPage.value ? history.showMore() : history.retry()" />
            <div v-if="history.hasNextPage.value && !history.isMoreError.value">
              <ShopButton variant="outline" data-slot="wallet-show-more" :loading="history.isFetchingNextPage.value" @click="history.showMore()">
                {{ t("profile.wallet.transactions.showMore") }}
              </ShopButton>
            </div>
          </template>
        </template>
      </section>
    </div>
    <WalletTopupDialog v-model:open="addBalanceOpen" :limits="limits" />
  </ProfileSection>
</template>
