<script setup lang="ts">
// The message shown once when the shopper comes back from the bank (wallet spec "The top-up
// lifecycle"). The server decided the outcome, never the browser's return: paid, not completed, we
// couldn't confirm it yet, received after the time limit, the link was replaced, still waiting, or
// the check itself failed. A polite status the shopper can dismiss.
import { IconAlertTriangle, IconCircleCheck, IconClockHour4, IconX } from "@tabler/icons-vue";
import type { TopupNotice } from "~/composables/useTopups";
import { formatToman } from "~~/shared/utils/mega-menu";

const props = defineProps<{ notice: TopupNotice }>();
const emit = defineEmits<{ dismiss: [] }>();

const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const message = computed(() => t(`profile.wallet.result.${props.notice.outcome.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase())}`, { amount: props.notice.amountToman === null ? "" : formatToman(props.notice.amountToman, digits.value) }));
const tone = computed(() => (props.notice.outcome === "succeeded" ? "success" : props.notice.outcome === "pending" || props.notice.outcome === "under_review" || props.notice.outcome === "late" ? "waiting" : "attention"));
</script>

<template>
  <div
    role="status"
    data-slot="wallet-topup-notice"
    :data-outcome="notice.outcome"
    :data-tone="tone"
    class="bg-shop-soft border-shop-line rounded-shop-card flex items-start gap-3 border px-4 py-3"
  >
    <IconCircleCheck v-if="tone === 'success'" aria-hidden="true" class="text-shop-ink mt-0.5 size-5 shrink-0" />
    <IconClockHour4 v-else-if="tone === 'waiting'" aria-hidden="true" class="text-shop-ink mt-0.5 size-5 shrink-0" />
    <IconAlertTriangle v-else aria-hidden="true" class="text-shop-ink mt-0.5 size-5 shrink-0" />
    <p class="text-shop-ink min-w-0 flex-1 text-sm leading-snug" data-slot="wallet-topup-notice-text">{{ message }}</p>
    <button
      type="button"
      data-slot="wallet-topup-notice-dismiss"
      :aria-label="t('profile.wallet.result.dismiss')"
      class="text-shop-muted hover:text-shop-ink focus-visible:ring-shop-ring -m-1 grid size-8 shrink-0 place-items-center rounded-full outline-none focus-visible:ring-2"
      @click="emit('dismiss')"
    >
      <IconX aria-hidden="true" class="size-4" />
    </button>
  </div>
</template>
