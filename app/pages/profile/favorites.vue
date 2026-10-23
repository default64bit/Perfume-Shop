<script setup lang="ts">
// Favorites (`/profile/favorites`): the shopper's favorite perfumes, newest first, 20 per batch with
// "Show more" (profile spec "Favorite perfumes"). Remove is optimistic with no confirmation or Undo
// and moves focus to the next row, or to the page heading when the list empties. The list loads on
// its own, so a failed read shows an inline Retry here while the shell around it stays.
import { focusAfterRemoval } from "~~/shared/utils/favorite-items";

const { t } = useI18n();
const routes = useShopRoutes();
const favorites = useFavoriteItems();
const listRef = ref<HTMLElement | null>(null);

async function onRemove(perfumeId: string) {
  const index = favorites.items.value.findIndex((item) => item.perfumeId === perfumeId);
  if (index === -1 || !(await favorites.remove(perfumeId))) return;
  await nextTick();
  const target = focusAfterRemoval(index, favorites.items.value.length);
  const rows = listRef.value?.querySelectorAll<HTMLElement>('[data-slot="favorite-remove"]');
  if (target !== null && rows?.[target]) rows[target].focus();
  else if (favorites.hasNextPage.value && rows?.length) rows[rows.length - 1]!.focus();
  else document.getElementById("profile-favorites-title")?.focus();
}
</script>

<template>
  <ProfileSection section="favorites" :error="favorites.isError.value" @retry="favorites.retry()">
    <template v-if="favorites.isPending.value">
      <p class="sr-only" role="status">{{ t("profile.favorites.loading") }}</p>
      <FavoritesSkeleton />
    </template>
    <template v-else-if="favorites.hasData.value">
      <EmptyState v-if="favorites.items.value.length === 0 && !favorites.hasNextPage.value" kind="favorites" :title="t('profile.favorites.empty.title')" :description="t('profile.favorites.empty.description')">
        <template #actions>
          <NuxtLink
            :to="routes.shop()"
            data-slot="favorites-browse"
            class="rounded-shop-pill bg-shop-surface text-shop-ink border-shop-line hover:bg-shop-soft focus-visible:ring-shop-ring ring-offset-shop-bg inline-flex h-10.25 items-center justify-center border px-5 text-sm font-medium whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
          >
            {{ t("profile.favorites.browse") }}
          </NuxtLink>
        </template>
      </EmptyState>
      <div v-else class="flex flex-col gap-4">
        <ul ref="listRef" data-slot="favorite-list" :aria-label="t('profile.favorites.ariaList')" class="flex flex-col gap-3">
          <FavoriteRow v-for="item in favorites.items.value" :key="item.perfumeId" :item="item" @remove="onRemove(item.perfumeId)" />
        </ul>
        <InlineRetry v-if="favorites.isMoreError.value" :message="t('profile.favorites.moreFailed')" @retry="favorites.hasNextPage.value ? favorites.showMore() : favorites.retry()" />
        <div v-if="favorites.hasNextPage.value && !favorites.isMoreError.value">
          <ShopButton variant="outline" data-slot="favorites-show-more" :loading="favorites.isFetchingNextPage.value" @click="favorites.showMore()">
            {{ t("profile.favorites.showMore") }}
          </ShopButton>
        </div>
      </div>
    </template>
  </ProfileSection>
</template>
