import { useQuery } from "@tanstack/vue-query";
import type { AdminAuditList } from "~~/shared/schemas/admin-audit-log";

export const ADMIN_AUDIT_LOG_KEY = ["admin", "audit-log"] as const;

// Untyped alias: Nitro's generated route typings are too deep to infer for these calls.
const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;

/** The newest page of audit events. Never polled; viewing it writes nothing. */
export function useAdminAuditLog() {
  return useQuery({
    queryKey: [...ADMIN_AUDIT_LOG_KEY, "list"] as const,
    queryFn: () => request("/api/v1/admin/audit-log", { headers: { accept: "application/json" } }) as Promise<AdminAuditList>,
    // Client-only: a server-side run has no session cookie, so its 401 would flip the session-ended dialog on.
    enabled: import.meta.client,
    staleTime: 0,
    retry: false,
  });
}
