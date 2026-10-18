import type { SessionPayload } from "./session-state";

const ADMIN_ADDRESS = /^\/(en\/)?admin(\/|$)/i;

/** The admin address: `/admin` or `/en/admin` and everything below, any case, with or without a trailing slash. */
export function isAdminAddress(path: string): boolean {
  return ADMIN_ADDRESS.test(path.split(/[?#]/, 1)[0] ?? "");
}

/**
 * The client route middleware's verdict. It only improves client navigation (the server gate is the
 * authority): deny anything that is not an admin holding the page's permission. The Dashboard
 * declares no permission.
 */
export function adminRouteAccess(
  session: Pick<SessionPayload, "loggedIn"> & { user?: { isAdmin: boolean; permissions: readonly string[] } } | undefined,
  permission: string | undefined,
): "allow" | "deny" {
  const user = session?.loggedIn ? session.user : undefined;
  if (!user?.isAdmin) return "deny";
  return !permission || user.permissions.includes(permission) ? "allow" : "deny";
}
