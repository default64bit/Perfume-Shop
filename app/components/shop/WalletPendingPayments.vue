<script setup lang="ts">
// "Pending payments" (wallet spec): one row per top-up that is still open or under review, between the
// balance card and the history; absent when there are none. A waiting row shows its deadline; a row
// under review says nothing is added until the payment is verified. A waiting row offers Continue
// payment while the server says it is allowed (a redirect is left and nothing unresolved is in
// flight); a refused or failed start is shown on that row. Top-ups are never merged: each has its
// own row, and there is no shopper cancel in v1.
import type { PendingTopup } from "~~/shared/schemas/wallet";
import { formatDateTime } from "~~/shared/utils/format-date";
import { formatToman } from "~~/shared/utils/mega-menu";

defineProps<{ topups: PendingTopup[] }>();
const { t, locale } = useI18n();
const actions = useTopupActions();
// One row at a time is being sent to the bank; a row's failure stays on that row until it is retried.
const busyId = ref<string | null>(null);
const rowError = ref<Record<string, "notOpen" | "unavailable" | "startFailed" | "network" | "failed">>({});

async function onContinue(id: string) {
  if (busyId.value) return;
  busyId.value = id;
  const { [id]: _cleared, ...others } = rowError.value;
  rowError.value = others;
  const outcome = await actions.continuePayment(id);
  if (outcome.status === "started") {
    // Stay busy: the browser is on its way to the bank.
    await navigateTo(outcome.redirectUrl, { external: true });
    return;
  }
  if (outcome.status !== "unauthenticated") rowError.value = { ...rowError.value, [id]: outcome.status === "not_open" ? "notOpen" : outcome.status === "start_failed" ? "startFailed" : outcome.status };
  busyId.value = null;
}
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const id = useId();
</script>

<template>
  <section v-if="topups.length > 0" data-slot="wallet-pending" :aria-labelledby="`pending-${id}`" class="flex flex-col gap-3">
    <h2 :id="`pending-${id}`" class="text-shop-ink text-lg leading-snug font-semibold">{{ t("profile.wallet.pending.title") }}</h2>
    <ul class="flex flex-col gap-3">
      <li
        v-for="topup in topups"
        :key="topup.id"
        data-slot="pending-topup"
        :data-state="topup.state"
        class="bg-shop-surface border-shop-line rounded-shop-card flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border px-5 py-4"
      >
        <div class="flex min-w-0 flex-col gap-1">
          <p class="text-shop-ink text-lg font-medium"><bdi>{{ t("profile.wallet.amount", { amount: formatToman(topup.amountToman, digits) }) }}</bdi></p>
          <p v-if="topup.state === 'under_review'" data-slot="pending-note" class="text-shop-muted text-xs leading-snug">{{ t("profile.wallet.pending.reviewNote") }}</p>
          <p v-else-if="!topup.canContinue" data-slot="pending-note" class="text-shop-muted text-xs leading-snug">{{ t("profile.wallet.pending.singleLinkNote") }}</p>
          <p v-if="rowError[topup.id]" data-slot="pending-error" :data-error="rowError[topup.id]" class="text-shop-destructive text-xs leading-snug" role="alert">
            {{ rowError[topup.id] === "notOpen" ? t("profile.wallet.continue.notOpen") : rowError[topup.id] === "startFailed" ? t("profile.wallet.topup.errors.startFailed") : t(`profile.wallet.topup.errors.${rowError[topup.id]}`) }}
          </p>
        </div>
        <div class="flex flex-col items-end gap-2 text-end">
          <p
            data-slot="pending-state"
            class="rounded-shop-pill px-3 py-1 text-xs font-medium"
            :class="topup.state === 'waiting' ? 'bg-shop-soft text-shop-ink' : 'bg-shop-inverse text-shop-inverse-ink'"
          >
            {{ topup.state === "waiting" ? t("profile.wallet.pending.waiting") : t("profile.wallet.pending.review") }}
          </p>
          <p class="text-shop-muted text-xs mb-1">
            <time data-slot="pending-time" :datetime="topup.deadlineAt">
              {{ topup.state === "waiting" ? t("profile.wallet.pending.until", { time: formatDateTime(topup.deadlineAt, digits) }) : t("profile.wallet.pending.deadline", { time: formatDateTime(topup.deadlineAt, digits) }) }}
            </time>
          </p>
          <ShopButton
            v-if="topup.canContinue"
            variant="outline"
            data-slot="pending-continue"
            class="mt-1"
            :loading="busyId === topup.id"
            :disabled="busyId !== null && busyId !== topup.id"
            :aria-label="t('profile.wallet.continue.label', { amount: formatToman(topup.amountToman, digits) })"
            @click="onContinue(topup.id)"
          >
            {{ t("profile.wallet.continue.action") }}
          </ShopButton>
        </div>
      </li>
    </ul>
  </section>
</template>
