import { useQuery } from "@tanstack/vue-query";
import type { BrandOption, TaxonomyOption } from "~~/shared/schemas/admin-options";

export type OptionKind = "brands" | "scent-notes" | "occasions";
export type AdminOption = BrandOption | TaxonomyOption;

// Untyped alias: Nitro's generated route typings are too deep to infer for these calls.
const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;

export const adminOptionsKey = (kind: OptionKind) => ["admin", "options", kind] as const;

/**
 * Read-only lookups for pickers and filters (`GET /api/v1/admin/options/<kind>`): the records
 * matching the text (at most 50), and/or the records with the given ids (so a selected value always
 * has its label). Client-only, like every admin read, because a server-side run has no session cookie.
 */
export function useAdminOptions(kind: OptionKind, params: Ref<{ q?: string; ids?: string[]; limit?: number }>, enabled: Ref<boolean> = ref(true)) {
  return useQuery({
    queryKey: computed(() => [...adminOptionsKey(kind), params.value.q ?? "", (params.value.ids ?? []).join(","), params.value.limit ?? 50] as const),
    queryFn: () => {
      const { q, ids, limit } = params.value;
      return request(`/api/v1/admin/options/${kind}`, {
        query: { ...(q ? { q } : {}), ...(ids?.length ? { ids: ids.join(",") } : {}), ...(limit ? { limit } : {}) },
        headers: { accept: "application/json" },
      }) as Promise<{ items: AdminOption[] }>;
    },
    enabled: computed(() => import.meta.client && enabled.value && (params.value.ids === undefined || params.value.ids.length > 0)),
    staleTime: 15_000,
    retry: false,
  });
}
