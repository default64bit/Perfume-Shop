import { useInfiniteQuery, useQueryClient } from "@tanstack/vue-query";
import type { CatalogListPage } from "~~/shared/schemas/catalog-list";
import type { ShopState } from "~~/shared/schemas/shop-query";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { normalizeShopQuery, shopQueryString } from "~~/shared/utils/shop-url";

export const SHOP_CATALOG_KEY = ["shop-catalog"] as const;
const keyFor = (queryString: string) => [...SHOP_CATALOG_KEY, queryString] as const;

/**
 * The shop catalog for the URL's state (shop-page spec). The URL query is parsed leniently into a
 * canonical state; the batches are one infinite query keyed by that state's canonical query string,
 * so a state change is a different cache entry and a late response for an old state can never be
 * appended to the new one. The first batch is fetched on the server (the page renders it for every
 * valid URL state) and reused on the client.
 *
 * Filter and sort changes elsewhere use history `replace`; a search is a deliberate new query and
 * uses `push`. A brand, note or occasion id the API reports as matching no entity is removed from
 * the URL with `replace` (the cached results are reused, no second request). A Promotion filter that is
 * not live is dropped the same way, and `promotionNotice` says why until the shopper dismisses it.
 */
export function useShopCatalog() {
  const route = useRoute();
  const queryClient = useQueryClient();
  const routes = useShopRoutes();
  const { t, locale } = useI18n();
  const requestFetch = import.meta.server ? useRequestFetch() : null;

  const normalized = computed(() => normalizeShopQuery(route.query));
  const state = computed(() => normalized.value.state);

  const query = useInfiniteQuery({
    queryKey: computed(() => keyFor(normalized.value.queryString)),
    // The request is built from the key alone, so it always matches the cache entry it fills.
    queryFn: ({ queryKey, pageParam }) => {
      const params = [queryKey[1], pageParam ? `cursor=${encodeURIComponent(pageParam)}` : ""].filter(Boolean).join("&");
      return (requestFetch ?? $fetch)<CatalogListPage>(`/api/v1/catalog/perfumes${params ? `?${params}` : ""}`, {
        headers: { accept: "application/json" },
        // ofetch retries a failed GET once by default; a failed batch is shown and retried by the shopper only.
        retry: 0,
      });
    },
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    staleTime: 60_000,
    // A failed batch is retried by the shopper (Retry), never automatically.
    retry: false,
    refetchOnWindowFocus: false,
  });
  // Registered on the server AND the client (it never runs on the client), for the same reason as the
  // landing feed: a server-only hook would shift generated ids and break hydration.
  onServerPrefetch(async () => {
    try {
      await query.suspense();
    } catch {
      // A failed first batch renders the error state; it must not fail the page.
    }
  });

  const items = computed(() => query.data.value?.pages.flatMap((page) => page.items) ?? []);
  const status = computed<"loading" | "error" | "ready">(() => {
    if (query.data.value) return "ready";
    if (query.isFetching.value) return "loading";
    return query.isError.value ? "error" : "loading";
  });
  const hasFilters = computed(() => {
    const s = state.value;
    return (
      s.brand.length + s.note.length + s.occasion.length + s.gender.length + s.temperature.length > 0 ||
      s.priceMin !== undefined ||
      s.priceMax !== undefined ||
      s.size !== undefined ||
      s.available ||
      s.promotion !== undefined
    );
  });

  // "N more perfumes loaded" after each further batch; cleared when the state changes.
  const announcement = ref("");
  watch(
    () => query.data.value?.pages.length ?? 0,
    (now, before) => {
      const last = query.data.value?.pages[now - 1];
      if (before >= 1 && now > before && last) {
        announcement.value = t("shop.catalog.list.moreLoaded", { count: toLocaleDigits(String(last.items.length), locale.value === "en" ? "en" : "fa") });
      }
    },
  );
  // "Results updated" once the results of a changed state are in; not on the first load.
  let announcedFor = normalized.value.queryString;
  watch([() => normalized.value.queryString, status], ([queryString, now]) => {
    if (queryString === announcedFor) return;
    announcement.value = "";
    if (now !== "ready") return;
    announcedFor = queryString;
    // Emptied first so the same text announced again is still a change for a screen reader.
    void nextTick(() => (announcement.value = t("shop.catalog.list.updated")));
  });

  function fetchNextPage() {
    if (query.hasNextPage.value && !query.isFetchingNextPage.value) void query.fetchNextPage();
  }

  const go = (next: Partial<ShopState>, replace: boolean) => navigateTo(routes.shopState(next), { replace });
  /** A search keeps the filters and sort and replaces `q` (an empty text removes it); it is a new history entry. */
  const search = (text: string) => go({ ...state.value, q: text.trim() || undefined }, false);
  const clearSearch = () => go({ ...state.value, q: undefined }, false);
  /** Clear all: every filter, price and `available`; `q` and `sort` stay. A filter change replaces the entry. */
  const clearFilters = () => go({ q: state.value.q, sort: state.value.sort }, true);

  function dropUnknownIds() {
    const unknown = new Set(query.data.value?.pages[0]?.unknownIds ?? []);
    if (unknown.size === 0) return;
    const current = state.value;
    const known = (id: string) => !unknown.has(id);
    const cleaned: ShopState = { ...current, brand: current.brand.filter(known), note: current.note.filter(known), occasion: current.occasion.filter(known) };
    if (cleaned.brand.length + cleaned.note.length + cleaned.occasion.length === current.brand.length + current.note.length + current.occasion.length) return;
    // The results do not depend on an ignored id: reuse them under the cleaned URL's key. This is a
    // correction of the address, not a change of results, so it is not announced.
    queryClient.setQueryData(keyFor(shopQueryString(cleaned)), query.data.value);
    announcedFor = shopQueryString(cleaned);
    void go(cleaned, true);
  }
  if (import.meta.client) {
    onMounted(dropUnknownIds);
    watch(() => query.data.value?.pages[0]?.unknownIds, dropUnknownIds);
  }

  // The notice outlives the rewritten address: it stays until dismissed or a new live filter arrives.
  const promotionNotice = ref(false);
  function dropUnavailablePromotion() {
    if (!query.data.value?.pages[0]?.promotionUnavailable || state.value.promotion === undefined) return;
    const cleaned: ShopState = { ...state.value, promotion: undefined };
    // The server listed every perfume, so those results are the cleaned address's results.
    queryClient.setQueryData(keyFor(shopQueryString(cleaned)), query.data.value);
    announcedFor = shopQueryString(cleaned);
    promotionNotice.value = true;
    void go(cleaned, true);
  }
  if (import.meta.client) {
    onMounted(dropUnavailablePromotion);
    watch(() => query.data.value?.pages[0]?.promotionUnavailable, dropUnavailablePromotion);
  }
  /** The live Promotion the results are filtered by, for the chip. */
  const promotion = computed(() => (state.value.promotion ? (query.data.value?.pages[0]?.promotion ?? null) : null));
  /** Removes only the Promotion filter; every other filter, `q` and `sort` stay. */
  const clearPromotion = () => go({ ...state.value, promotion: undefined }, true);

  return {
    state,
    items,
    status,
    hasNextPage: computed(() => query.hasNextPage.value),
    isFetchingNextPage: computed(() => query.isFetchingNextPage.value),
    nextPageError: computed(() => query.isFetchNextPageError.value),
    hasFilters,
    hasQuery: computed(() => !!state.value.q),
    announcement,
    fetchNextPage,
    retry: () => query.refetch(),
    retryNextPage: () => query.fetchNextPage(),
    search,
    clearSearch,
    clearFilters,
    promotion,
    clearPromotion,
    promotionNotice,
  };
}
