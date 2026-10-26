import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { parseApiError, parseFieldErrors } from "~~/shared/utils/api-error-client";
import type { AdminShopSettings, CheckoutStatus, DeliverySaveBody, GiftWrapSaveBody, TrackingSaveBody } from "~~/shared/schemas/admin-shop-settings";

export const ADMIN_SHOP_SETTINGS_KEY = ["admin", "shop-settings"] as const;

// Untyped alias: Nitro's generated route typings are too deep to infer for these calls.
const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;
const BASE = "/api/v1/admin/shop-settings";

export function useAdminShopSettings() {
  return useQuery({
    queryKey: [...ADMIN_SHOP_SETTINGS_KEY, "values"] as const,
    queryFn: () => request(BASE, { headers: { accept: "application/json" } }) as Promise<AdminShopSettings>,
    // Client-only: a server-side run has no session cookie, so its 401 would flip the session-ended dialog on.
    enabled: import.meta.client,
    retry: false,
  });
}

/** Whether checkout can open, for the Orders page alert; readable without the settings permission. */
export function useCheckoutStatus() {
  return useQuery({
    queryKey: [...ADMIN_SHOP_SETTINGS_KEY, "status"] as const,
    queryFn: () => request(`${BASE}/status`, { headers: { accept: "application/json" } }) as Promise<CheckoutStatus>,
    enabled: import.meta.client,
    retry: false,
  });
}

/** `current` of a `409 stale_settings` body: the settings as they are now. */
export function currentSettingsOf(error: unknown): AdminShopSettings | null {
  const current = (error as { data?: { data?: { current?: unknown } } } | null)?.data?.data?.current;
  return typeof current === "object" && current !== null ? (current as AdminShopSettings) : null;
}

/** One save per card; a success replaces the cached settings, so the other cards pick up the new version too. */
export function useShopSettingsMutations() {
  const queryClient = useQueryClient();
  const values = [...ADMIN_SHOP_SETTINGS_KEY, "values"] as const;
  const onSuccess = (saved: AdminShopSettings) => {
    queryClient.setQueryData(values, saved);
    queryClient.invalidateQueries({ queryKey: [...ADMIN_SHOP_SETTINGS_KEY, "status"] });
  };
  /**
   * Reads a failed save: a `409 stale_settings` puts the current values in the cache (so every card reloads
   * from them) and reports `stale`; a validation failure reports the field error codes the server sent.
   */
  function explain(error: unknown): { stale: boolean; fieldErrors: Record<string, string[]> } {
    const parsed = parseApiError(error);
    if (parsed.status === 409 && parsed.code === "stale_settings") {
      const current = currentSettingsOf(error);
      if (current) queryClient.setQueryData(values, current);
      else queryClient.invalidateQueries({ queryKey: values });
      return { stale: true, fieldErrors: {} };
    }
    return { stale: false, fieldErrors: parsed.status === 400 ? parseFieldErrors(error) : {} };
  }
  return {
    explain,
    delivery: useMutation({ mutationFn: (body: DeliverySaveBody) => request(`${BASE}/delivery`, { method: "PUT", body }) as Promise<AdminShopSettings>, onSuccess }),
    giftWrap: useMutation({ mutationFn: (body: GiftWrapSaveBody) => request(`${BASE}/gift-wrap`, { method: "PUT", body }) as Promise<AdminShopSettings>, onSuccess }),
    tracking: useMutation({ mutationFn: (body: TrackingSaveBody) => request(`${BASE}/tracking`, { method: "PUT", body }) as Promise<AdminShopSettings>, onSuccess }),
  };
}
