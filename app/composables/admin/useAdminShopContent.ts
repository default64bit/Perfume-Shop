import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import type { AdminAbout, AdminContact } from "~~/shared/schemas/admin-shop-content";

export const ADMIN_SHOP_CONTENT_KEY = ["admin", "shop-content"] as const;

// Untyped alias: Nitro's generated route typings are too deep to infer for these calls.
const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;
const BASE = "/api/v1/admin/shop-content";

export function useAdminContact() {
  return useQuery({
    queryKey: [...ADMIN_SHOP_CONTENT_KEY, "contact"] as const,
    queryFn: () => request(`${BASE}/contact`, { headers: { accept: "application/json" } }) as Promise<AdminContact>,
    // Client-only: a server-side run has no session cookie, so its 401 would flip the session-ended dialog on.
    enabled: import.meta.client,
    retry: false,
    // The form keeps what the admin typed; it takes a new version only on save or Reload, never silently.
    refetchOnWindowFocus: false,
  });
}

/** `current` of a `409 stale_content` body: the record as it is now. */
export function currentContentOf<T>(error: unknown): T | null {
  const current = (error as { data?: { data?: { current?: unknown } } } | null)?.data?.data?.current;
  return typeof current === "object" && current !== null ? (current as T) : null;
}

/** Whole-document save of the Contact tab; a success replaces the cached record (the new version, editor and badge). */
export function useSaveContact() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: unknown) => request(`${BASE}/contact`, { method: "PUT", body }) as Promise<AdminContact>,
    onSuccess: (saved) => queryClient.setQueryData([...ADMIN_SHOP_CONTENT_KEY, "contact"], saved),
  });
}

export function useAdminAbout() {
  return useQuery({
    queryKey: [...ADMIN_SHOP_CONTENT_KEY, "about"] as const,
    queryFn: () => request(`${BASE}/about`, { headers: { accept: "application/json" } }) as Promise<AdminAbout>,
    enabled: import.meta.client,
    retry: false,
    refetchOnWindowFocus: false,
  });
}

/** Whole-document save of the About tab; a success replaces the cached record (the new version, editor, hero and badge). */
export function useSaveAbout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: unknown) => request(`${BASE}/about`, { method: "PUT", body }) as Promise<AdminAbout>,
    onSuccess: (saved) => queryClient.setQueryData([...ADMIN_SHOP_CONTENT_KEY, "about"], saved),
  });
}
