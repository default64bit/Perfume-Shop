import type { H3Event } from "h3";
import type { PermissionKey } from "../../shared/constants/permissions";
import { authorizeAdmin, authorizeAllPermissions, authorizeAnyPermission, authorizePermission, authorizeUser, type AdminActor } from "../services/authorization";
import type { ResolvedSession } from "../services/session.service";
import { resolveAuthSession } from "./auth-session";

/** Requires any valid session: 401 `unauthenticated` otherwise. Ownership checks stay in services. */
export async function requireUser(event: H3Event): Promise<ResolvedSession> {
  return authorizeUser(await resolveAuthSession(event));
}

/** Call first in every admin handler: 401 without a session, 403 without the permission. */
export async function requirePermission(
  event: H3Event,
  key: PermissionKey,
  // Injectable so the guard can be exercised without a database; handlers never pass it.
  resolve: (event: H3Event) => Promise<ResolvedSession | null> = resolveAuthSession,
): Promise<AdminActor> {
  return authorizePermission(await resolve(event), key);
}

/** Admin handler guard for an admin's own state (their inbox, their notification settings): 401 without a session, 403 for a non-admin. */
export async function requireAdmin(event: H3Event, resolve: (event: H3Event) => Promise<ResolvedSession | null> = resolveAuthSession): Promise<AdminActor> {
  return authorizeAdmin(await resolve(event));
}

/** Admin handler guard for lookups open to several permissions: 401 without a session, 403 holding none of the keys. */
export async function requireAnyPermission(
  event: H3Event,
  keys: readonly PermissionKey[],
  resolve: (event: H3Event) => Promise<ResolvedSession | null> = resolveAuthSession,
): Promise<AdminActor> {
  return authorizeAnyPermission(await resolve(event), keys);
}

/** Admin handler guard for actions that need several permissions at once: 401 without a session, 403 unless every key is held. */
export async function requireAllPermissions(
  event: H3Event,
  keys: readonly PermissionKey[],
  resolve: (event: H3Event) => Promise<ResolvedSession | null> = resolveAuthSession,
): Promise<AdminActor> {
  return authorizeAllPermissions(await resolve(event), keys);
}
