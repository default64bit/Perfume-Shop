<script setup lang="ts">
// Orders (`/profile/orders`, and `/profile/orders/{orderId}` with the order dialog open over it; profile
// spec "Orders list", "Order dialog"): the shopper's orders newest first, 10 per batch with "Show more",
// filtered by `?state=`. The list loads on its own, so a failed read shows an inline Retry here while the
// shell around it stays. The dialog is client-side only (it reads its own order); closing it returns to
// the list with the same filter, and a direct visit shows the list behind it on All.
import { orderStateKey, parseStateFilter, stateQuery } from "~~/shared/utils/profile-orders";

const { t } = useI18n();
const route = useRoute();
const routes = useShopRoutes();
const filter = computed(() => parseStateFilter(route.query.state));
const orderId = computed(() => (typeof route.params.orderId === "string" && route.params.orderId ? route.params.orderId : null));
const orders = useProfileOrders(filter);
const stateLabel = computed(() => t(`profile.orders.states.${orderStateKey(filter.value)}`));

const listUrl = computed(() => ({ path: routes.orders(), query: stateQuery(filter.value) }));
const closeDialog = () => navigateTo(listUrl.value);
</script>

<template>
  <ProfileSection section="orders" :error="orders.isError.value" @retry="orders.retry()">
    <div class="flex flex-col gap-6">
      <OrderStatePills :active="filter" />
      <template v-if="orders.isPending.value">
        <p class="sr-only" role="status">{{ t("profile.orders.loading") }}</p>
        <OrdersSkeleton />
      </template>
      <template v-else-if="orders.hasData.value">
        <div v-if="orders.items.value.length === 0 && !orders.hasNextPage.value" class="bg-shop-surface border-shop-line rounded-shop-panel border py-10">
          <EmptyState v-if="!filter" kind="orders" :title="t('profile.orders.empty.title')" :description="t('profile.orders.empty.description')">
            <template #actions>
              <NuxtLink
                :to="routes.shop()"
                data-slot="orders-browse"
                class="rounded-shop-pill bg-shop-surface text-shop-ink border-shop-line hover:bg-shop-soft focus-visible:ring-shop-ring ring-offset-shop-bg inline-flex h-10.25 items-center justify-center border px-5 text-sm font-medium whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
              >
                {{ t("profile.orders.empty.browse") }}
              </NuxtLink>
            </template>
          </EmptyState>
          <EmptyState v-else kind="orders" :title="t('profile.orders.noMatch.title', { state: stateLabel })">
            <template #actions>
              <NuxtLink
                :to="{ path: routes.orders() }"
                data-slot="orders-show-all"
                class="rounded-shop-pill bg-shop-surface text-shop-ink border-shop-line hover:bg-shop-soft focus-visible:ring-shop-ring ring-offset-shop-bg inline-flex h-10.25 items-center justify-center border px-5 text-sm font-medium whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
              >
                {{ t("profile.orders.noMatch.showAll") }}
              </NuxtLink>
            </template>
          </EmptyState>
        </div>
        <div v-else class="flex flex-col gap-4">
          <ul data-slot="order-list" :aria-label="t('profile.orders.ariaList')" class="flex flex-col gap-3">
            <OrderCard v-for="order in orders.items.value" :key="order.id" :order="order" :filter="filter" />
          </ul>
          <InlineRetry v-if="orders.isMoreError.value" :message="t('profile.orders.moreFailed')" @retry="orders.hasNextPage.value ? orders.showMore() : orders.retry()" />
          <div v-if="orders.hasNextPage.value && !orders.isMoreError.value">
            <ShopButton variant="outline" data-slot="orders-show-more" :loading="orders.isFetchingNextPage.value" @click="orders.showMore()">{{ t("profile.orders.showMore") }}</ShopButton>
          </div>
        </div>
      </template>
    </div>
    <ClientOnly>
      <OrderDialog v-if="orderId" :key="orderId" :order-id="orderId" :filter="filter" @close="closeDialog()" />
    </ClientOnly>
  </ProfileSection>
</template>
