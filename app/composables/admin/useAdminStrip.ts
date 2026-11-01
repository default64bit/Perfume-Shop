import { toValue, type MaybeRefOrGetter } from "vue";
import { useQuery } from "@tanstack/vue-query";
import type { StripKey } from "~~/shared/constants/analytics";
import type { Strip } from "~~/shared/schemas/admin-analytics";
import { ADMIN_NAV_COUNTS_KEY } from "./useAdminNavCounts";

// Untyped alias: Nitro's generated route typings are too deep to infer for these calls.
const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;

/**
 * A page's analytics strip: one request (`.specs/admin-analytics/spec.md` "Analytics strips on admin pages"). Its "now" figures
 * are live on the server, so it is always stale; it refetches on focus, after a mutation that moves a queue (the key sits under
 * the nav-counts key, like the Order pipeline) and never on a timer. It ignores the page's search and filters.
 */
export function useAdminStrip(stripKey: StripKey, id?: MaybeRefOrGetter<string | undefined>) {
  return useQuery({
    queryKey: [...ADMIN_NAV_COUNTS_KEY, "strip", stripKey, computed(() => toValue(id) ?? null)] as const,
    queryFn: () => request(`/api/v1/admin/analytics/strips/${stripKey}`, { headers: { accept: "application/json" }, query: toValue(id) ? { id: toValue(id) } : undefined }) as Promise<Strip>,
    enabled: import.meta.client,
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: false,
    retry: false,
  });
}
