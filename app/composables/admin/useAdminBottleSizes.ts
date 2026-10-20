import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import type { AdminBottleSizeList, AdminBottleSizeRow } from "~~/shared/schemas/admin-bottle-sizes";
import { adminPrerequisitesKey } from "~/composables/admin/useAdminPrerequisites";

export const ADMIN_BOTTLE_SIZES_KEY = ["admin", "bottle-sizes"] as const;

// Untyped alias: Nitro's generated route typings are too deep to infer for these calls.
const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;
const BASE = "/api/v1/admin/bottle-sizes";

export function useAdminBottleSizesList(params: Ref<{ page: number }>) {
  return useQuery({
    queryKey: computed(() => [...ADMIN_BOTTLE_SIZES_KEY, "list", params.value.page] as const),
    queryFn: () => request(BASE, { query: { page: params.value.page }, headers: { accept: "application/json" } }) as Promise<AdminBottleSizeList>,
    placeholderData: keepPreviousData,
    // Client-only: a server-side run has no session cookie, so its 401 would flip the session-ended
    // dialog on in the server-rendered state. The page shows its loading skeleton until hydration.
    enabled: import.meta.client,
    retry: false,
  });
}

/** Mutations of the Bottle sizes page. A success refreshes the lists and the Products checklist ("Enabled bottle size"); errors surface to the caller. */
export function useBottleSizeMutations() {
  const queryClient = useQueryClient();
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ADMIN_BOTTLE_SIZES_KEY }),
      queryClient.invalidateQueries({ queryKey: adminPrerequisitesKey }),
    ]);
  };
  return {
    create: useMutation({ mutationFn: (input: { sizeMl: string | number }) => request(BASE, { method: "POST", body: input }) as Promise<AdminBottleSizeRow>, onSuccess: refresh }),
  };
}
