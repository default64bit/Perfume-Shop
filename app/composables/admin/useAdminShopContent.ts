import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import type { AdminAbout, AdminContact, AdminFaq, AdminFaqList } from "~~/shared/schemas/admin-shop-content";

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

const FAQS_KEY = [...ADMIN_SHOP_CONTENT_KEY, "faqs"] as const;

/** Every FAQ entry in public order (the FAQ tab has no pagination). */
export function useAdminFaqs() {
  return useQuery({
    queryKey: FAQS_KEY,
    queryFn: () => request(`${BASE}/faqs`, { headers: { accept: "application/json" } }) as Promise<AdminFaqList>,
    enabled: import.meta.client,
    retry: false,
    // A refetch during a reorder would undo the order shown while it saves.
    refetchOnWindowFocus: false,
  });
}

/**
 * Create, edit and delete reload the list; a reorder replaces it with the server's answer. `showOrder` puts an order
 * in the cache before the server answers (every move saves at once) and `restore` puts a previous list back.
 */
export function useFaqMutations() {
  const queryClient = useQueryClient();
  const reload = () => queryClient.invalidateQueries({ queryKey: FAQS_KEY });
  const setList = (list: AdminFaqList) => queryClient.setQueryData(FAQS_KEY, list);
  return {
    create: useMutation({
      mutationFn: (body: unknown) => request(`${BASE}/faqs`, { method: "POST", body }) as Promise<AdminFaq>,
      onSuccess: reload,
    }),
    update: useMutation({
      mutationFn: ({ id, body }: { id: string; body: unknown }) => request(`${BASE}/faqs/${id}`, { method: "PUT", body }) as Promise<AdminFaq>,
      onSuccess: reload,
    }),
    remove: useMutation({
      mutationFn: (id: string) => request(`${BASE}/faqs/${id}`, { method: "DELETE" }),
      onSettled: reload,
    }),
    reorder: useMutation({
      mutationFn: (ids: string[]) => request(`${BASE}/faqs/order`, { method: "PUT", body: { ids } }) as Promise<AdminFaqList>,
      onSuccess: setList,
    }),
    showOrder: (items: AdminFaq[]) => setList({ items: items.map((item, index) => ({ ...item, position: index + 1 })) }),
    restore: setList,
    reload,
  };
}
