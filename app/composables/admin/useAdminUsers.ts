import { keepPreviousData, useQuery } from "@tanstack/vue-query";
import type { AdminUserList } from "~~/shared/schemas/admin-users";
import { buildUserListUrlQuery, type UserListState } from "~~/shared/utils/user-list-url";

export const ADMIN_USERS_KEY = ["admin", "users"] as const;

// Untyped alias: Nitro's generated route typings are too deep to infer for these calls.
const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;

/** One page of the Users list; the previous rows stay while the next page or filter loads. */
export function useAdminUsersList(state: Ref<UserListState>) {
  return useQuery({
    queryKey: computed(() => [...ADMIN_USERS_KEY, "list", JSON.stringify(buildUserListUrlQuery(state.value))] as const),
    queryFn: () => request("/api/v1/admin/users", { query: buildUserListUrlQuery(state.value), headers: { accept: "application/json" } }) as Promise<AdminUserList>,
    placeholderData: keepPreviousData,
    // Client-only: a server-side run has no session cookie, so its 401 would flip the session-ended
    // dialog on in the server-rendered state. The page shows its loading skeleton until hydration.
    enabled: import.meta.client,
    // Refetched when the list is opened again (an account may have changed); never polled.
    staleTime: 0,
    retry: false,
  });
}
