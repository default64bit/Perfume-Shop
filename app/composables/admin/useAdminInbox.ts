import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { INBOX_POPOVER_LIMIT, type InboxList } from "~~/shared/schemas/admin-notifications";
import { inboxApiQuery, type InboxUrlState } from "~~/shared/utils/inbox-url";
import { ADMIN_NAV_COUNTS_KEY } from "./useAdminNavCounts";

export const ADMIN_INBOX_KEY = ["admin", "inbox"] as const;
const BASE = "/api/v1/admin/notifications";

// Untyped alias: Nitro's generated route typings are too deep to infer for these calls.
const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;

/** One page of the Notifications page; the previous rows stay while the next page or tab loads. Never polled. */
export function useAdminInboxList(state: Ref<InboxUrlState>) {
  return useQuery({
    queryKey: computed(() => [...ADMIN_INBOX_KEY, "list", JSON.stringify(inboxApiQuery(state.value))] as const),
    queryFn: () => request(BASE, { query: inboxApiQuery(state.value), headers: { accept: "application/json" } }) as Promise<InboxList>,
    placeholderData: keepPreviousData,
    // Client-only: a server-side run has no session cookie, so its 401 would show the session-ended dialog.
    enabled: import.meta.client,
    staleTime: 0,
    retry: false,
  });
}

/** The Popover's newest open items; loaded each time it opens, never before. */
export function useAdminInboxPopover(open: Ref<boolean>) {
  return useQuery({
    queryKey: [...ADMIN_INBOX_KEY, "popover"] as const,
    queryFn: () => request(BASE, { query: { tab: "open", limit: INBOX_POPOVER_LIMIT }, headers: { accept: "application/json" } }) as Promise<InboxList>,
    enabled: computed(() => import.meta.client && open.value),
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
}

/** Read state changes, then every inbox list and the bell count read again. */
export function useInboxMutations() {
  const queryClient = useQueryClient();
  const refresh = () => Promise.all([queryClient.invalidateQueries({ queryKey: ADMIN_INBOX_KEY }), queryClient.invalidateQueries({ queryKey: ADMIN_NAV_COUNTS_KEY })]);
  return {
    markRead: useMutation({ mutationFn: (id: string) => request(`${BASE}/${id}/read`, { method: "POST" }), onSuccess: refresh }),
    markUnread: useMutation({ mutationFn: (id: string) => request(`${BASE}/${id}/read`, { method: "DELETE" }), onSuccess: refresh }),
    /** The cutoff is the moment of the click: items that arrive later stay unread. */
    markAllRead: useMutation({ mutationFn: () => request(`${BASE}/read-all`, { method: "POST", body: { before: new Date().toISOString() } }), onSuccess: refresh }),
  };
}
