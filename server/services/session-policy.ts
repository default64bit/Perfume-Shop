// Session lifetimes (authentication spec). The policy follows the account's CURRENT state: whoever
// holds a role is subject to the admin policy even if the row was created under the user policy.

export interface SessionPolicy {
  idleSeconds: number;
  absoluteSeconds: number;
}

export const USER_SESSION_POLICY: SessionPolicy = { idleSeconds: 30 * 86_400, absoluteSeconds: 90 * 86_400 };
export const ADMIN_SESSION_POLICY: SessionPolicy = { idleSeconds: 30 * 60, absoluteSeconds: 12 * 3600 };

/** `idle_expires_at` is written at most once per this many seconds per session. */
export const ACTIVITY_WRITE_INTERVAL_SECONDS = 60;

export const policyFor = (isAdmin: boolean): SessionPolicy => (isAdmin ? ADMIN_SESSION_POLICY : USER_SESSION_POLICY);

const plus = (date: Date, seconds: number) => new Date(date.getTime() + seconds * 1000);

export interface SessionTimes {
  createdAt: Date;
  lastSeenAt: Date;
  revokedAt: Date | null;
}

export function absoluteExpiryOf(createdAt: Date, isAdmin: boolean): Date {
  return plus(createdAt, policyFor(isAdmin).absoluteSeconds);
}

export function isSessionLive(session: SessionTimes, isAdmin: boolean, now: Date): boolean {
  if (session.revokedAt) return false;
  const policy = policyFor(isAdmin);
  return plus(session.createdAt, policy.absoluteSeconds) > now && plus(session.lastSeenAt, policy.idleSeconds) > now;
}

export const shouldWriteActivity = (lastSeenAt: Date, now: Date): boolean =>
  now.getTime() - lastSeenAt.getTime() >= ACTIVITY_WRITE_INTERVAL_SECONDS * 1000;
