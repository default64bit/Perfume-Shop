import { AUTH_SESSION_KEY } from "~/composables/useAuthSession";
import { adminRouteAccess } from "~~/shared/utils/admin-access";
import type { SessionPayload } from "~~/shared/utils/session-state";

// Backs the server admin gate for client navigation and the per-page permission. It is a safety
// net, never the authority: it can only deny. During SSR it runs on the server render, so a missing
// page permission becomes a real HTTP 404. Idempotent: a second run reaches the same verdict.
export default defineNuxtRouteMiddleware(async (to) => {
  const client = useNuxtApp().$queryClient;
  const requestFetch = import.meta.server ? useRequestFetch() : null;
  let session = client.getQueryData<SessionPayload>(AUTH_SESSION_KEY);
  if (!session) {
    session = await client
      .fetchQuery({
        queryKey: AUTH_SESSION_KEY,
        queryFn: () => (requestFetch ?? $fetch)<SessionPayload>("/api/v1/auth/session", { headers: { accept: "application/json" } }),
        staleTime: Infinity,
      })
      .catch(() => undefined);
  }
  const permission = to.meta.permission as string | undefined;
  if (adminRouteAccess(session, permission) === "deny") {
    return abortNavigation(createError({ statusCode: 404, statusMessage: "Not Found", fatal: true }));
  }
});
