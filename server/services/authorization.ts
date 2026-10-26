import type { PermissionKey } from "../../shared/constants/permissions";
import { DomainError } from "../utils/domain-errors";
import type { ResolvedSession } from "./session.service";

/** What a permission-guarded handler hands to services (admin-shell spec). */
export interface AdminActor {
  userId: string;
  /** Holds the super role (read per request); only a super actor may act on a super account. */
  isSuper: boolean;
  permissions: readonly string[];
  has(key: PermissionKey): boolean;
}

const unauthenticated = () => new DomainError(401, "Unauthorized", "unauthenticated");
const forbidden = () => new DomainError(403, "Forbidden", "forbidden");

/** 401 `unauthenticated` for no, expired, revoked or disabled sessions; never a hidden 404. */
export function authorizeUser(session: ResolvedSession | null): ResolvedSession {
  if (!session) throw unauthenticated();
  return session;
}

/**
 * 401 without a valid session, 403 for a valid session that is not an admin or lacks the key.
 * The session was resolved from authoritative database state, so a UI that hides a control never
 * changes what this allows.
 */
export function authorizePermission(session: ResolvedSession | null, key: PermissionKey): AdminActor {
  const valid = authorizeUser(session);
  if (!valid.isAdmin || !valid.permissions.includes(key)) throw forbidden();
  return {
    userId: valid.userId,
    isSuper: valid.isSuper,
    permissions: valid.permissions,
    has: (permission) => valid.permissions.includes(permission),
  };
}

/** Any admin, whatever their roles grant: for an admin's own pages and settings, which carry no permission key. */
export function authorizeAdmin(session: ResolvedSession | null): AdminActor {
  const valid = authorizeUser(session);
  if (!valid.isAdmin) throw forbidden();
  return {
    userId: valid.userId,
    isSuper: valid.isSuper,
    permissions: valid.permissions,
    has: (permission) => valid.permissions.includes(permission),
  };
}

/** Like `authorizePermission`, but any one of several keys is enough (read-only lookups used by more than one page). */
export function authorizeAnyPermission(session: ResolvedSession | null, keys: readonly PermissionKey[]): AdminActor {
  const valid = authorizeUser(session);
  if (!valid.isAdmin || !keys.some((key) => valid.permissions.includes(key))) throw forbidden();
  return {
    userId: valid.userId,
    isSuper: valid.isSuper,
    permissions: valid.permissions,
    has: (permission) => valid.permissions.includes(permission),
  };
}

/** Like `authorizePermission`, but every one of several keys is required (an action that spans permissions, such as creating an admin). */
export function authorizeAllPermissions(session: ResolvedSession | null, keys: readonly PermissionKey[]): AdminActor {
  const valid = authorizeUser(session);
  if (!valid.isAdmin || !keys.every((key) => valid.permissions.includes(key))) throw forbidden();
  return {
    userId: valid.userId,
    isSuper: valid.isSuper,
    permissions: valid.permissions,
    has: (permission) => valid.permissions.includes(permission),
  };
}
