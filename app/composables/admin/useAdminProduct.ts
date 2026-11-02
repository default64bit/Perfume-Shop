import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import type { AdminProductDocument, ProductDocument } from "~~/shared/schemas/admin-products";
import { ADMIN_PRODUCTS_KEY } from "./useAdminProducts";

// Untyped alias: Nitro's generated route typings are too deep to infer for these calls.
const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;
const BASE = "/api/v1/admin/products";

export const adminProductKey = (id: string) => [...ADMIN_PRODUCTS_KEY, "document", id] as const;

/** The editable document of one perfume. Client-only, like every admin read (a server-side run has no session cookie). */
export function useAdminProductDocument(id: Ref<string>) {
  return useQuery({
    queryKey: computed(() => adminProductKey(id.value)),
    queryFn: () => request(`${BASE}/${id.value}`, { headers: { accept: "application/json" } }) as Promise<AdminProductDocument>,
    enabled: import.meta.client,
    retry: false,
    // The page owns its form state; a background refetch must not replace what the admin is typing.
    refetchOnMount: false,
    staleTime: Infinity,
  });
}

/** Create and save; a success refreshes the lists and stores the returned document. Errors surface to the caller. */
export function useProductMutations() {
  const queryClient = useQueryClient();
  const stored = (document: AdminProductDocument) => {
    queryClient.setQueryData(adminProductKey(document.id), document);
    return queryClient.invalidateQueries({ queryKey: [...ADMIN_PRODUCTS_KEY, "list"] });
  };
  return {
    create: useMutation({
      mutationFn: (body: ProductDocument) => request(BASE, { method: "POST", body }) as Promise<AdminProductDocument>,
      onSuccess: stored,
    }),
    save: useMutation({
      mutationFn: ({ id, body, expectedUpdatedAt }: { id: string; body: ProductDocument; expectedUpdatedAt: string }) =>
        request(`${BASE}/${id}`, { method: "PUT", body: { ...body, expectedUpdatedAt } }) as Promise<AdminProductDocument>,
      onSuccess: stored,
    }),
  };
}

export type ProductStateAction = "publish" | "archive" | "restore";

/**
 * The lifecycle actions (publish, archive, restore, availability). Each sends the document version it
 * acted on, stores the returned document and refreshes the lists; errors surface to the caller.
 */
export function useProductStateMutations() {
  const queryClient = useQueryClient();
  const stored = (document: AdminProductDocument) => {
    queryClient.setQueryData(adminProductKey(document.id), document);
    return queryClient.invalidateQueries({ queryKey: [...ADMIN_PRODUCTS_KEY, "list"] });
  };
  return {
    transition: useMutation({
      mutationFn: ({ id, action, expectedUpdatedAt }: { id: string; action: ProductStateAction; expectedUpdatedAt: string }) =>
        request(`${BASE}/${id}/${action}`, { method: "POST", body: { expectedUpdatedAt } }) as Promise<AdminProductDocument>,
      onSuccess: stored,
    }),
    availability: useMutation({
      mutationFn: ({ id, available, expectedUpdatedAt }: { id: string; available: boolean; expectedUpdatedAt: string }) =>
        request(`${BASE}/${id}/availability`, { method: "POST", body: { available, expectedUpdatedAt } }) as Promise<AdminProductDocument>,
      onSuccess: stored,
    }),
  };
}

/** The enabled bottle sizes, for the Prices tab of a new product (an existing one carries them in its document). */
export function useEnabledSizes(enabled: Ref<boolean>) {
  return useQuery({
    queryKey: [...ADMIN_PRODUCTS_KEY, "enabled-sizes"] as const,
    queryFn: () => request("/api/v1/admin/options/bottle-sizes", { headers: { accept: "application/json" } }) as Promise<{ items: { id: string; sizeMl: number }[] }>,
    enabled: computed(() => import.meta.client && enabled.value),
    staleTime: 30_000,
    retry: false,
  });
}
