import { useMutation, useQueries, useQueryClient } from "@tanstack/vue-query";
import { toast } from "vue-sonner";
import { FAVORITE_LOOKUP_MAX, type FavoriteLookupResult } from "~~/shared/schemas/favorites";
import { useSignInDialogStore } from "~/stores/sign-in-dialog";

export const FAVORITES_KEY = ["favorites"] as const;

// Untyped alias: Nitro's generated route typings are too deep to infer for these calls.
const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;

export const favoriteUrl = (perfumeId: string) => `/api/v1/me/favorites/${perfumeId}`;
export const saveFavorite = (perfumeId: string) => request(favoriteUrl(perfumeId), { method: "PUT" });

/**
 * Favorite state for the perfumes on screen. The shared-cached HTML carries no heart state: only
 * after the client's session read does a signed-in visitor look favorites up; a guest makes no
 * call, and tapping a heart opens the sign-in dialog with a favorite intent that completes once
 * after sign-in. The ids are looked up one batch at a time (the lookup cap, in the order given: a
 * growing grid appends batches and never re-sorts or truncates the earlier ones), and the answers
 * merge into one set. Toggling updates the heart at once and rolls back on failure.
 */
export function useFavorites(perfumeIds: Ref<string[]>) {
  const { t } = useI18n();
  // The router's current route, not `useRoute()`: behind the product dialog `useRoute()` is still the shop.
  const currentRoute = useRouter().currentRoute;
  const session = useAuthSession();
  const queryClient = useQueryClient();
  const dialog = useSignInDialogStore();

  const batches = computed(() => {
    const unique = [...new Set(perfumeIds.value)];
    const out: string[][] = [];
    for (let i = 0; i < unique.length; i += FAVORITE_LOOKUP_MAX) out.push(unique.slice(i, i + FAVORITE_LOOKUP_MAX));
    return out;
  });
  const keyOf = (batch: string[]) => [...FAVORITES_KEY, [...batch].sort().join(",")] as const;

  const lookups = useQueries({
    queries: computed(() =>
      batches.value.map((batch) => ({
        queryKey: keyOf(batch),
        queryFn: () => request("/api/v1/me/favorites", { query: { ids: batch.join(",") }, headers: { accept: "application/json" } }) as Promise<FavoriteLookupResult>,
        enabled: session.isSignedIn.value,
        staleTime: 30_000,
        retry: false,
        refetchOnWindowFocus: false,
      })),
    ),
  });

  const favorited = computed(() => new Set(lookups.value.flatMap((lookup) => lookup.data?.favoriteIds ?? [])));
  const isFavorite = (perfumeId: string) => favorited.value.has(perfumeId);

  const mutation = useMutation({
    mutationFn: ({ perfumeId, favorite }: { perfumeId: string; favorite: boolean; previous: FavoriteLookupResult | undefined; key: readonly string[] }) =>
      request(favoriteUrl(perfumeId), { method: favorite ? "PUT" : "DELETE" }),
    onError: (_error, { previous, key: snapshotKey }) => {
      queryClient.setQueryData(snapshotKey, previous);
      toast.error(t("landing.popular.favoriteFailed"));
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: FAVORITES_KEY }),
    retry: false,
  });

  function toggle(perfumeId: string) {
    if (!session.isSignedIn.value) {
      dialog.open({ intent: { kind: "favorite", payload: { perfumeId }, returnPath: currentRoute.value.fullPath } });
      return;
    }
    // Optimistic and synchronous, so the heart flips on the tap; a failed write restores the snapshot.
    const batch = batches.value.find((candidate) => candidate.includes(perfumeId));
    if (!batch) return;
    const snapshotKey = keyOf(batch);
    const previous = queryClient.getQueryData<FavoriteLookupResult>(snapshotKey);
    const favorite = !isFavorite(perfumeId);
    const next = new Set(previous?.favoriteIds ?? []);
    if (favorite) next.add(perfumeId);
    else next.delete(perfumeId);
    queryClient.setQueryData<FavoriteLookupResult>(snapshotKey, { favoriteIds: [...next] });
    mutation.mutate({ perfumeId, favorite, previous, key: snapshotKey });
  }

  return { isFavorite, toggle };
}
