import { useQuery } from "@tanstack/vue-query";
import type { DashboardPreferences, NeedsAttentionModule } from "~~/shared/schemas/admin-dashboard";
import { ADMIN_NAV_COUNTS_KEY } from "./useAdminNavCounts";

/** The Dashboard's preferences: one query for the layout, ranges and Chart style (admin-dashboard spec "Client data"). */
export const ADMIN_DASHBOARD_KEY = ["admin", "dashboard-preferences"] as const;
/**
 * Needs attention counts the same queues as the menu badges, so its key sits under the nav-counts key: every
 * mutation that moves a queue already invalidates `ADMIN_NAV_COUNTS_KEY`, which refreshes this module with it.
 */
export const NEEDS_ATTENTION_KEY = [...ADMIN_NAV_COUNTS_KEY, "needs-attention"] as const;

// Untyped alias: Nitro's generated route typings are too deep to infer for these calls.
const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;

/** Client-only: a server-side run has no session cookie, so its 401 would show the session-ended dialog. */
export function useAdminDashboardPreferences() {
  return useQuery({
    queryKey: ADMIN_DASHBOARD_KEY,
    queryFn: () => request("/api/v1/admin/account/dashboard", { headers: { accept: "application/json" } }) as Promise<DashboardPreferences>,
    enabled: import.meta.client,
    staleTime: 60_000,
    retry: false,
  });
}

/**
 * The Needs attention module: live counts, never cached (`gcTime: 0`, always stale), refetched when the window
 * regains focus and after a queue mutation, and never polled.
 */
export function useNeedsAttention() {
  return useQuery({
    queryKey: NEEDS_ATTENTION_KEY,
    queryFn: () => request("/api/v1/admin/analytics/modules/needs-attention", { headers: { accept: "application/json" } }) as Promise<NeedsAttentionModule>,
    enabled: import.meta.client,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: true,
    refetchOnReconnect: false,
    refetchInterval: false,
    retry: false,
  });
}
