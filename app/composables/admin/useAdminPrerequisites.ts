import { useQuery } from "@tanstack/vue-query";
import type { PrerequisiteRecord, PrerequisiteStatus } from "~~/shared/constants/admin-prerequisites";

export const adminPrerequisitesKey = ["admin", "prerequisites"] as const;

// Untyped alias: Nitro's generated route typings are too deep to infer for these calls.
const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;

/** The server-computed "met" flags of a record's setup checklist. Client-only, like every admin read. */
export function useAdminPrerequisites(record: PrerequisiteRecord) {
  return useQuery({
    queryKey: [...adminPrerequisitesKey, record] as const,
    queryFn: () => request("/api/v1/admin/prerequisites", { query: { record }, headers: { accept: "application/json" } }) as Promise<PrerequisiteStatus>,
    enabled: import.meta.client,
    staleTime: 0,
    retry: false,
  });
}
