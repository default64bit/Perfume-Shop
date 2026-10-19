import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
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
 * after the client's session read does a signed-in visitor make one private lookup for the visible
 * ids; a guest makes none, and tapping a heart opens the sign-in dialog with a favorite intent that
 * completes once after sign-in. Toggling updates the heart at once and rolls back on failure.
 */
export function useFavorites(perfumeIds: Ref<string[]>) {
  const { t } = useI18n();
  const route = useRoute();
  const session = useAuthSession();
  const queryClient = useQueryClient();
  const dialog = useSignInDialogStore();

  const ids = computed(() => [...new Set(perfumeIds.value)].sort().slice(0, FAVORITE_LOOKUP_MAX));
  const key = computed(() => [...FAVORITES_KEY, ids.value.join(",")] as const);

  const lookup = useQuery({
    queryKey: key,
    queryFn: () =>
      request("/api/v1/me/favorites", { query: { ids: ids.value.join(",") }, headers: { accept: "application/json" } }) as Promise<FavoriteLookupResult>,
    enabled: computed(() => session.isSignedIn.value && ids.value.length > 0),
    staleTime: 30_000,
    retry: false,
    refetchOnWindowFocus: false,
  });

  const favorited = computed(() => new Set(lookup.data.value?.favoriteIds ?? []));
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
      dialog.open({ intent: { kind: "favorite", payload: { perfumeId }, returnPath: route.fullPath } });
      return;
    }
    // Optimistic and synchronous, so the heart flips on the tap; a failed write restores the snapshot.
    const snapshotKey = key.value;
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
