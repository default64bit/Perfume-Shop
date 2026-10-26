import { keepPreviousData, useQuery } from "@tanstack/vue-query";
import type { AdminContactMessageList } from "~~/shared/schemas/admin-contact-messages";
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
