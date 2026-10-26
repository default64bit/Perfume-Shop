import { useQuery, useQueryClient } from "@tanstack/vue-query";
import type { AdminNavCounts } from "~~/shared/schemas/admin-nav-counts";

export const ADMIN_NAV_COUNTS_KEY = ["admin", "nav-counts"] as const;
/** How long a count is fresh: focus and navigation refetch only after this (admin-shell spec). */
export const NAV_COUNTS_STALE_MS = 30_000;

// Untyped alias: Nitro's generated route typings are too deep to infer for this call.
const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;

/**
 * The queue counts behind the menu badges: one query, fetched when the admin layout mounts,
 * refetched on window focus and on admin navigation once older than 30 seconds, never polled. It
 * runs only while `wanted`; every admin has the bell, so the layout always wants it. A failure leaves no
 * data, so no badge shows.
 */
export function useAdminNavCounts(wanted: Ref<boolean>) {
  const route = useRoute();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ADMIN_NAV_COUNTS_KEY,
    queryFn: () => request("/api/v1/admin/nav-counts", { headers: { accept: "application/json" } }) as Promise<AdminNavCounts>,
    enabled: computed(() => import.meta.client && wanted.value),
    staleTime: NAV_COUNTS_STALE_MS,
    refetchOnWindowFocus: true,
    refetchOnReconnect: false,
    refetchInterval: false,
    retry: false,
  });
  watch(
    () => route.fullPath,
    () => {
      if (wanted.value) void queryClient.refetchQueries({ queryKey: ADMIN_NAV_COUNTS_KEY, stale: true });
    },
  );
  return { counts: computed<Partial<AdminNavCounts>>(() => (query.isError.value ? {} : (query.data.value ?? {}))) };
}

/** For mutations that change a count (a review moderation): refetch the badges now. */
export function useInvalidateNavCounts() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: ADMIN_NAV_COUNTS_KEY });
}
