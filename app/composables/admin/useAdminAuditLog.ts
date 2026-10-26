import { keepPreviousData, useQuery } from "@tanstack/vue-query";
import type { AdminAuditEvent, AdminAuditList } from "~~/shared/schemas/admin-audit-log";

export const ADMIN_AUDIT_LOG_KEY = ["admin", "audit-log"] as const;
const BASE = "/api/v1/admin/audit-log";

// Untyped alias: Nitro's generated route typings are too deep to infer for these calls.
const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;

/** One page of audit events at the cursor (none = the newest). The previous page stays while the next loads. Never polled. */
export function useAdminAuditLog(cursor: Ref<string | undefined>) {
  return useQuery({
    queryKey: computed(() => [...ADMIN_AUDIT_LOG_KEY, "list", cursor.value ?? null] as const),
    queryFn: () => request(BASE, { query: cursor.value ? { cursor: cursor.value } : {}, headers: { accept: "application/json" } }) as Promise<AdminAuditList>,
    placeholderData: keepPreviousData,
    // Client-only: a server-side run has no session cookie, so its 401 would flip the session-ended dialog on.
    enabled: import.meta.client,
    staleTime: 0,
    retry: false,
  });
}

/** One event in full, fetched the first time its card opens and kept for the page (events are immutable). */
export function useAdminAuditEvent(id: Ref<string>, enabled: Ref<boolean>) {
  return useQuery({
    queryKey: computed(() => [...ADMIN_AUDIT_LOG_KEY, "event", id.value] as const),
    queryFn: () => request(`${BASE}/${id.value}`, { headers: { accept: "application/json" } }) as Promise<AdminAuditEvent>,
    enabled: computed(() => import.meta.client && enabled.value),
    staleTime: Infinity,
    retry: false,
  });
}
