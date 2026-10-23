<script setup lang="ts">
// "Pending payments" (wallet spec): one row per top-up that is still open or under review, between the
// balance card and the history; absent when there are none. A waiting row shows its deadline; a row
// under review says nothing is added until the payment is verified. Continue payment is wired in the
// top-up slice, so the rows are read-only here. Top-ups are never merged: each has its own row.
import type { PendingTopup } from "~~/shared/schemas/wallet";
import { formatDateTime } from "~~/shared/utils/format-date";
import { formatToman } from "~~/shared/utils/mega-menu";

defineProps<{ topups: PendingTopup[] }>();
const { t, locale } = useI18n();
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
          <p class="text-shop-ink text-sm font-medium"><bdi>{{ t("profile.wallet.amount", { amount: formatToman(topup.amountToman, digits) }) }}</bdi></p>
          <p v-if="topup.state === 'under_review'" data-slot="pending-note" class="text-shop-muted text-xs leading-snug">{{ t("profile.wallet.pending.reviewNote") }}</p>
        </div>
        <div class="flex flex-col items-end gap-1 text-end">
          <p
            data-slot="pending-state"
            class="rounded-shop-pill px-3 py-1 text-xs font-medium"
            :class="topup.state === 'waiting' ? 'bg-shop-soft text-shop-ink' : 'bg-shop-inverse text-shop-inverse-ink'"
          >
            {{ topup.state === "waiting" ? t("profile.wallet.pending.waiting") : t("profile.wallet.pending.review") }}
          </p>
          <p class="text-shop-muted text-xs">
            <time data-slot="pending-time" :datetime="topup.deadlineAt">
              {{ topup.state === "waiting" ? t("profile.wallet.pending.until", { time: formatDateTime(topup.deadlineAt, digits) }) : t("profile.wallet.pending.deadline", { time: formatDateTime(topup.deadlineAt, digits) }) }}
            </time>
          </p>
        </div>
      </li>
    </ul>
  </section>
</template>
