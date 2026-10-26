<script setup lang="ts">
// The balance card (Figma `Profile / Wallet` 120:4879; wallet spec "A user can view their own wallet
// balances"): the large figure is what the shopper can spend (posted minus holds); an always-visible
// strip shows the posted Balance and the amount On hold (a zero hold reads 0); when funds are held a
// muted line says they are released if the order is cancelled or expires. Add balance opens the
// top-up flow (wired in its own slice: the card only raises the event).
import type { WalletResponse } from "~~/shared/schemas/wallet";
import { formatToman } from "~~/shared/utils/mega-menu";

const props = defineProps<{ wallet: Pick<WalletResponse, "postedBalanceToman" | "heldToman" | "availableToman"> }>();
const emit = defineEmits<{ "add-balance": [] }>();

const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const money = (amount: number) => t("profile.wallet.amount", { amount: formatToman(amount, digits.value) });
const spendable = computed(() => money(props.wallet.availableToman));
</script>

<template>
  <section data-slot="wallet-balance" :aria-label="t('profile.wallet.spendable')" class="bg-shop-surface border-shop-line rounded-shop-panel flex flex-col gap-4 border p-6">
    <div class="flex flex-col gap-2">
      <p class="text-shop-muted text-[13px] leading-none">{{ t("profile.wallet.spendable") }}</p>
      <p data-slot="wallet-spendable" class="text-shop-ink text-[40px] leading-tight font-semibold"><bdi>{{ spendable }}</bdi></p>
    </div>
    <dl data-slot="wallet-strip" class="bg-shop-soft rounded-shop-card grid grid-cols-2 gap-3 px-4 py-3 text-[13px]">
      <div class="flex flex-col gap-1">
        <dt class="text-shop-muted">{{ t("profile.wallet.balance") }}</dt>
        <dd data-slot="wallet-posted" class="text-shop-ink font-medium"><bdi>{{ money(wallet.postedBalanceToman) }}</bdi></dd>
      </div>
      <div class="flex flex-col gap-1">
        <dt class="text-shop-muted">{{ t("profile.wallet.onHold") }}</dt>
        <dd data-slot="wallet-held" class="text-shop-ink font-medium"><bdi>{{ money(wallet.heldToman) }}</bdi></dd>
      </div>
    </dl>
    <p v-if="wallet.heldToman > 0" data-slot="wallet-held-note" class="text-shop-muted -mt-1 text-[13px] leading-snug">{{ t("profile.wallet.heldNote") }}</p>
    <div>
      <ShopButton data-slot="wallet-add-balance" @click="emit('add-balance')">{{ t("profile.wallet.addBalance") }}</ShopButton>
    </div>
  </section>
</template>
