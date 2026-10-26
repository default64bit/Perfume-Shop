<script setup lang="ts">
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ADMIN_NAV_ICONS } from "~/components/admin/admin-nav-icons";
import AdminWalletAdjustDialog from "~/components/admin/AdminWalletAdjustDialog.vue";
import AdminWalletHistory from "~/components/admin/AdminWalletHistory.vue";
import AdminWalletHolds from "~/components/admin/AdminWalletHolds.vue";
import AdminWalletPending from "~/components/admin/AdminWalletPending.vue";
import { useAdminBreadcrumbs } from "~/composables/admin/useAdminBreadcrumbs";
import { useAdminWallet, useAdminWalletTransactions } from "~/composables/admin/useAdminWallets";
import { parseApiError } from "~~/shared/utils/api-error-client";
import { formatPhoneForDisplay } from "~~/shared/utils/locale-digits";
import { localizedPath } from "~~/shared/utils/locale-path";
import { formatToman } from "~~/shared/utils/mega-menu";
import { buildWalletListUrlQuery, parseWalletListUrl } from "~~/shared/utils/wallet-list-url";

// One wallet (admin-wallets spec "Wallet detail page"), keyed by user id so a user with no wallet
// row reads as zeros. Balances, holds and pending payments come from one query; the history is its own
// query and needs `view-wallet-transactions`. Both refetch on mount and focus and never poll.
definePageMeta({ permission: "view-wallets" });

const { t, locale } = useI18n();
const route = useRoute();
const router = useRouter();
const { session } = useAuthSession();

const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const userId = computed(() => String(route.params.userId));
const permissions = computed(() => (session.value?.loggedIn ? (session.value.user?.permissions ?? []) : []));
const canSeeTransactions = computed(() => permissions.value.includes("view-wallet-transactions"));
const canOpenReconciliation = computed(() => permissions.value.includes("view-payment-reconciliation"));
// Adjust balance needs `adjust-wallets` and is never offered on the admin's own wallet.
const canAdjust = computed(() => permissions.value.includes("adjust-wallets") && Boolean(wallet.value) && !wallet.value?.ownWallet);
const adjustOpen = ref(false);

const detail = useAdminWallet(userId);
const wallet = computed(() => detail.data.value);
const notFound = computed(() => detail.isError.value && parseApiError(detail.error.value).status === 404);

// The history page lives in `historyPage`; the list's own `q`, `filter` and `page` ride along so the
// Wallets crumb returns to the list as the admin left it.
const historyPage = computed({
  get: () => {
    const n = Number(route.query.historyPage);
    return Number.isInteger(n) && n >= 1 ? n : 1;
  },
  set: (next: number) => router.replace({ query: { ...route.query, historyPage: next > 1 ? String(next) : undefined } }),
});
const history = useAdminWalletTransactions(userId, historyPage, canSeeTransactions);

const listState = computed(() => parseWalletListUrl(route.query));
const listPath = computed(() => {
  const query = new URLSearchParams(buildWalletListUrlQuery(listState.value)).toString();
  return `${localizedPath("/admin/wallets", digits.value)}${query ? `?${query}` : ""}`;
});
const displayName = computed(() => {
  const user = wallet.value?.user;
  return user ? [user.givenName, user.familyName].filter(Boolean).join(" ") || t("admin.wallets.noName") : "";
});
useHead({ title: () => (displayName.value ? `${displayName.value} · ${t("admin.nav.items.wallets")}` : t("admin.nav.items.wallets")) });

const breadcrumbs = useAdminBreadcrumbs();
watchEffect(() =>
  breadcrumbs.set([
    { labelKey: "admin.nav.groups.sales" },
    { labelKey: "admin.nav.items.wallets", to: listPath.value },
    { label: displayName.value || t("admin.wallets.detail.loadingName") },
  ]),
);
onBeforeUnmount(() => breadcrumbs.set(null));

const money = (amount: number) => t("admin.wallets.amount", { amount: formatToman(amount, digits.value) });
const stats = computed(() =>
  wallet.value
    ? [
        { key: "balance", value: wallet.value.postedBalanceToman },
        { key: "held", value: wallet.value.heldToman },
        { key: "spendable", value: wallet.value.availableToman },
      ]
    : [],
);
const hasPending = computed(() => Boolean(wallet.value && (wallet.value.pendingTopups.length || wallet.value.openCases.length)));
</script>

<template>
  <div class="flex flex-col gap-6">
    <div v-if="notFound" role="alert" class="grid justify-items-center gap-2 rounded-lg border p-10 text-center" data-slot="wallet-not-found">
      <h1 class="text-xl font-semibold">{{ t("admin.wallets.detail.notFound.title") }}</h1>
      <p class="text-muted-foreground text-sm">{{ t("admin.wallets.detail.notFound.description") }}</p>
      <Button as-child variant="outline" class="mt-2"><NuxtLink :to="listPath">{{ t("admin.wallets.detail.backToList") }}</NuxtLink></Button>
    </div>

    <template v-else>
      <AdminPageHeader :title="displayName || t('admin.wallets.detail.loadingName')" :icon="ADMIN_NAV_ICONS.wallets">
        <template v-if="canAdjust" #actions>
          <Button type="button" data-slot="adjust-balance-button" @click="adjustOpen = true">{{ t("admin.wallets.adjust.button") }}</Button>
        </template>
        <template v-if="wallet" #toolbar>
          <div class="flex flex-wrap items-center gap-2 text-sm" data-slot="wallet-user">
            <span dir="ltr">{{ formatPhoneForDisplay(wallet.user.phoneE164, digits) }}</span>
            <Badge v-if="wallet.user.disabled" variant="secondary">{{ t("admin.wallets.disabled") }}</Badge>
          </div>
        </template>
      </AdminPageHeader>

      <div v-if="detail.isError.value && !wallet" role="alert" class="flex flex-col items-start gap-3 rounded-lg border p-4" data-slot="wallet-load-error">
        <p class="text-sm font-medium">{{ t("admin.wallets.detail.loadError") }}</p>
        <Button type="button" variant="outline" size="sm" @click="detail.refetch()">{{ t("admin.shell.retry") }}</Button>
      </div>
      <div v-else-if="!wallet" class="grid gap-4" data-slot="wallet-loading" aria-busy="true">
        <div class="grid gap-3 sm:grid-cols-3"><Skeleton v-for="n in 3" :key="n" class="h-24 w-full" /></div>
        <Skeleton class="h-24 w-full" />
      </div>
      <template v-else>
        <div class="grid gap-3 sm:grid-cols-3" data-slot="wallet-stats">
          <Card v-for="stat in stats" :key="stat.key">
            <CardContent class="grid gap-1">
              <p class="text-muted-foreground text-sm">{{ t(`admin.wallets.detail.stats.${stat.key}`) }}</p>
              <p class="text-2xl font-semibold tabular-nums" :class="stat.key === 'held' ? 'text-orange-600 dark:text-orange-400' : undefined" :data-slot="`stat-${stat.key}`">{{ money(stat.value) }}</p>
            </CardContent>
          </Card>
        </div>
        <AdminWalletHolds :holds="wallet.holds" />
        <AdminWalletPending v-if="hasPending" :topups="wallet.pendingTopups" :cases="wallet.openCases" :can-open-reconciliation="canOpenReconciliation" />
      </template>

      <AdminWalletAdjustDialog v-if="wallet && canAdjust" v-model:open="adjustOpen" :wallet="wallet" />
      <AdminWalletHistory v-model:page="historyPage" :allowed="canSeeTransactions" :history="history" />
    </template>
  </div>
</template>
