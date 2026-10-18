import type { H3Event } from "h3";
import type { PermissionKey } from "../../shared/constants/permissions";
import { authorizePermission, authorizeUser, type AdminActor } from "../services/authorization";
import type { ResolvedSession } from "../services/session.service";
import { resolveAuthSession } from "./auth-session";

/** Requires any valid session: 401 `unauthenticated` otherwise. Ownership checks stay in services. */
export async function requireUser(event: H3Event): Promise<ResolvedSession> {
  return authorizeUser(await resolveAuthSession(event));
}

/** Call first in every admin handler: 401 without a session, 403 without the permission. */
export async function requirePermission(event: H3Event, key: PermissionKey): Promise<AdminActor> {
  return authorizePermission(await resolveAuthSession(event), key);
}
