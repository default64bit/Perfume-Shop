import type { Db, Executor } from "../database/types";
import * as sessions from "../repositories/auth-sessions.repository";
import { isSessionLive, policyFor, shouldWriteActivity } from "./session-policy";

export interface SessionPayload {
  loggedIn: boolean;
  user?: {
    givenName: string | null;
    familyName: string | null;
    isAdmin: boolean;
    permissions: string[];
  };
}

export interface ResolvedSession {
  sessionId: string;
  userId: string;
  isAdmin: boolean;
  /** Holds the super role, read per request from the account's role memberships. */
  isSuper: boolean;
  permissions: string[];
  givenName: string | null;
  familyName: string | null;
}

/**
 * Judges a session token against authoritative database state on every call: revocation, current
 * role (which picks the policy), idle and absolute expiry, and the account's enabled status. A valid
 * resolution extends `idle_expires_at`, written at most once per 60 s per session.
 */
export async function resolveSession(
  tokenHash: string,
  deps: { db: Db; now: () => Date },
): Promise<ResolvedSession | null> {
  const { db, now } = deps;
  const row = await sessions.findWithUser(db, tokenHash);
  if (!row || row.status === "disabled") return null;

  const { hasRole, isSuper, keys } = await sessions.permissionKeysForUser(db, row.userId);
  const at = now();
  if (!isSessionLive(row, hasRole, at)) return null;

  if (shouldWriteActivity(row.lastSeenAt, at)) {
    await sessions.touch(db, row.id, at, new Date(at.getTime() + policyFor(hasRole).idleSeconds * 1000));
  }
  return {
    sessionId: row.id,
    userId: row.userId,
    isAdmin: hasRole,
    isSuper: hasRole && isSuper,
    permissions: hasRole ? keys : [],
    givenName: row.givenName,
    familyName: row.familyName,
  };
}

/** The only fields the browser may learn: no id, phone, wallet, status or role list. */
export function toSessionPayload(session: ResolvedSession | null): SessionPayload {
  if (!session) return { loggedIn: false };
  return {
    loggedIn: true,
    user: {
      givenName: session.givenName,
      familyName: session.familyName,
      isAdmin: session.isAdmin,
      permissions: session.permissions,
    },
  };
}

/**
 * Revokes the session behind this token (reason `logout`). Idempotent: an unknown, expired or
 * already-revoked token, or no token at all, changes nothing. Other sessions of the account stay valid.
 */
export async function logout(tokenHash: string | null, deps: { db: Db; now: () => Date }): Promise<void> {
  if (!tokenHash) return;
  await sessions.revokeByTokenHash(deps.db, tokenHash, "logout", deps.now());
}

/** Signs an account out everywhere, used by disablement and demotion. */
export async function revokeAllSessions(
  userId: string,
  reason: string,
  deps: { db: Executor; now: () => Date },
): Promise<number> {
  return sessions.revokeAllForUser(deps.db, userId, reason, deps.now());
}
