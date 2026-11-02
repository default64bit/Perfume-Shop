import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { ADMIN_INBOX_KEY } from "~/composables/admin/useAdminInbox";
import { useInvalidateNavCounts } from "~/composables/admin/useAdminNavCounts";
import type { AdminContactMessageDetail, AdminContactMessageList } from "~~/shared/schemas/admin-contact-messages";
import { messageListApiQuery, type MessageListState } from "~~/shared/utils/contact-message-list";

export const ADMIN_CONTACT_MESSAGES_KEY = ["admin", "shop-content", "messages"] as const;

// Untyped alias: Nitro's generated route typings are too deep to infer for this call.
const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;

/** One inner tab of the Messages list; the previous rows stay while the next page or search loads. */
export function useAdminContactMessagesList(state: Ref<MessageListState>, enabled: Ref<boolean>) {
  return useQuery({
    queryKey: computed(() => [...ADMIN_CONTACT_MESSAGES_KEY, "list", JSON.stringify(messageListApiQuery(state.value))] as const),
    queryFn: () => request("/api/v1/admin/shop-content/messages", { query: messageListApiQuery(state.value), headers: { accept: "application/json" } }) as Promise<AdminContactMessageList>,
    placeholderData: keepPreviousData,
    // Client-only: a server-side run has no session cookie, so its 401 would flip the session-ended dialog on.
    enabled: computed(() => import.meta.client && enabled.value),
    retry: false,
    refetchOnWindowFocus: false,
  });
}

/** One message in full, for the Sheet (a deep link may name a message that is not on the current page). */
export function useAdminContactMessage(id: Ref<string | undefined>, enabled: Ref<boolean>) {
  return useQuery({
    queryKey: computed(() => [...ADMIN_CONTACT_MESSAGES_KEY, "one", id.value] as const),
    queryFn: () => request(`/api/v1/admin/shop-content/messages/${id.value}`, { headers: { accept: "application/json" } }) as Promise<AdminContactMessageDetail>,
    enabled: computed(() => import.meta.client && Boolean(id.value) && enabled.value),
    retry: false,
    refetchOnWindowFocus: false,
  });
}

/**
 * Mark a message handled. A success refetches the lists, the message, the menu badge and the inbox (the item is
 * resolved for everyone); errors surface to the caller.
 */
export function useHandleContactMessage() {
  const queryClient = useQueryClient();
  const invalidateNavCounts = useInvalidateNavCounts();
  return useMutation({
    mutationFn: (id: string) => request(`/api/v1/admin/shop-content/messages/${id}/handle`, { method: "POST" }) as Promise<AdminContactMessageDetail>,
    onSuccess: () => Promise.all([queryClient.invalidateQueries({ queryKey: ADMIN_CONTACT_MESSAGES_KEY }), queryClient.invalidateQueries({ queryKey: ADMIN_INBOX_KEY }), invalidateNavCounts()]),
  });
}
