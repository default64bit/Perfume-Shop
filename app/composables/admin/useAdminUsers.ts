import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import type { AdminUserList, AdminUserPage, UserCreateBody, UserNamesBody, UserReasonBody, UserRolesBody } from "~~/shared/schemas/admin-users";
import { buildUserListUrlQuery, type UserListState } from "~~/shared/utils/user-list-url";

export const ADMIN_USERS_KEY = ["admin", "users"] as const;
export const adminUserKey = (id: string) => [...ADMIN_USERS_KEY, "one", id] as const;
const BASE = "/api/v1/admin/users";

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

/** One account for the user page. Refetched on every mount; never polled. */
export function useAdminUser(id: Ref<string | undefined>) {
  return useQuery({
    queryKey: computed(() => adminUserKey(id.value ?? "") as readonly unknown[]),
    queryFn: () => request(`${BASE}/${id.value}`, { headers: { accept: "application/json" } }) as Promise<AdminUserPage>,
    enabled: computed(() => import.meta.client && Boolean(id.value)),
    refetchOnMount: "always",
    staleTime: 0,
    retry: false,
  });
}

/**
 * The account actions. Every success refetches the lists and the open user; errors surface to the
 * caller (the dialog), which maps the code to its own message. A mutation's response is the account
 * without the viewer's flags, so it is never written into the page's cache: the refetch is.
 */
export function useUserMutations() {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: ADMIN_USERS_KEY });
  const post = (url: string, body: unknown, method = "POST") => request(url, { method, body });
  return {
    create: useMutation({ mutationFn: (body: UserCreateBody) => post(BASE, body) as Promise<AdminUserPage>, onSuccess: refresh }),
    rename: useMutation({ mutationFn: ({ id, body }: { id: string; body: UserNamesBody }) => post(`${BASE}/${id}`, body, "PATCH"), onSuccess: refresh }),
    disable: useMutation({ mutationFn: ({ id, body }: { id: string; body: UserReasonBody }) => post(`${BASE}/${id}/disable`, body), onSuccess: refresh }),
    enable: useMutation({ mutationFn: ({ id, body }: { id: string; body: UserReasonBody }) => post(`${BASE}/${id}/enable`, body), onSuccess: refresh }),
    demote: useMutation({ mutationFn: ({ id, body }: { id: string; body: UserReasonBody }) => post(`${BASE}/${id}/demote`, body), onSuccess: refresh }),
    setRoles: useMutation({ mutationFn: ({ id, body }: { id: string; body: UserRolesBody }) => post(`${BASE}/${id}/roles`, body, "PUT"), onSuccess: refresh }),
  };
}
