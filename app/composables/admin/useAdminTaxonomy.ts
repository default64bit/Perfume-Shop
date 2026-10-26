import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import type { AdminTaxonomyList, AdminTaxonomyRow, TaxonomyInput, TaxonomyKind } from "~~/shared/schemas/admin-taxonomy";
import { TAXONOMY_UI } from "~~/shared/utils/taxonomy-kinds";

export const adminTaxonomyKey = (kind: TaxonomyKind) => ["admin", kind] as const;

// Untyped alias: Nitro's generated route typings are too deep to infer for these calls.
const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;

export function useAdminTaxonomyList(kind: TaxonomyKind, params: Ref<{ page: number; q: string }>) {
  const base = TAXONOMY_UI[kind].api;
  return useQuery({
    queryKey: computed(() => [...adminTaxonomyKey(kind), "list", params.value.page, params.value.q] as const),
    queryFn: () =>
      request(base, { query: { page: params.value.page, ...(params.value.q ? { q: params.value.q } : {}) }, headers: { accept: "application/json" } }) as Promise<AdminTaxonomyList>,
    placeholderData: keepPreviousData,
    // Client-only: a server-side run has no session cookie, so its 401 would flip the session-ended
    // dialog on in the server-rendered state. The page shows its loading skeleton until hydration.
    enabled: import.meta.client,
    retry: false,
  });
}

/** Create, update and delete; every success refreshes the lists of that record type. Errors surface to the caller. */
export function useTaxonomyMutations(kind: TaxonomyKind) {
  const base = TAXONOMY_UI[kind].api;
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: adminTaxonomyKey(kind) });
  return {
    create: useMutation({ mutationFn: (input: TaxonomyInput) => request(base, { method: "POST", body: input }) as Promise<AdminTaxonomyRow>, onSuccess: refresh }),
    update: useMutation({
      mutationFn: ({ id, input }: { id: string; input: TaxonomyInput }) => request(`${base}/${id}`, { method: "PATCH", body: input }) as Promise<AdminTaxonomyRow>,
      onSuccess: refresh,
    }),
    remove: useMutation({ mutationFn: (id: string) => request(`${base}/${id}`, { method: "DELETE" }), onSuccess: refresh }),
  };
}
