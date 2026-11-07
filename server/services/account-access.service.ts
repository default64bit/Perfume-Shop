import type { Db, Tx } from "../database/types";
import * as pushSubscriptions from "../repositories/admin-push-subscriptions.repository";
import * as telegramBindings from "../repositories/admin-telegram-bindings.repository";
import * as adminUsers from "../repositories/admin-users.repository";
import * as users from "../repositories/users.repository";
import { insertAuditEvent } from "../repositories/admin-audit.repository";
import { DomainError, invalidTransition, ownAccount, superRequired } from "../utils/domain-errors";
import { auditedTransaction, type AuditContext } from "./admin-audit.service";
import { revokeAllSessions } from "./session.service";

/** The acting admin, their audit context and the internal reason, which the audit event keeps. */
export interface AccountActionRequest {
  actor: { userId: string; isSuper: boolean };
  context: AuditContext;
  reason: string;
}

/**
 * Locks the account row and applies the rules every disable, enable and demote shares
 * (admin-accounts spec), in this order: unknown id, the default admin, one's own account, and a super
 * account for a non-super actor. The caller authorized the permission.
 */
async function lockProtectedAccount(tx: Tx, userId: string, request: AccountActionRequest) {
  const account = await adminUsers.lockUser(tx, userId);
  if (!account) throw new DomainError(404, "Not Found", "not_found");
  if (account.isDefaultAdmin) throw new DomainError(409, "Conflict", "default_admin_protected");
  if (userId === request.actor.userId) throw ownAccount();
  if (account.holdsSuper && !request.actor.isSuper) throw superRequired();
  return account;
}

async function lockForStatusChange(tx: Tx, userId: string, request: AccountActionRequest, from: "active" | "disabled") {
  const account = await lockProtectedAccount(tx, userId, request);
  if (account.status !== from) throw invalidTransition();
  return account;
}

/**
 * Ends the admin's active Telegram binding (it stays off until verified again) and audits it in the
 * same transaction. The row names the binding and the reason only: no phone, no Telegram payload.
 */
async function invalidateTelegramBinding(tx: Tx, userId: string, reason: string, request: AccountActionRequest, at: Date) {
  const bindingId = await telegramBindings.invalidateActiveForAdmin(tx, userId, reason, at);
  if (!bindingId) return;
  await insertAuditEvent(tx, {
    actorUserId: request.actor.userId,
    action: "telegram-binding.invalidate",
    entityType: "admin_telegram_binding",
    entityId: bindingId,
    outcome: "success",
    changeSummary: { reason },
    correlationId: request.context.correlationId ?? null,
  });
}

/**
 * Deletes every browser push device of the admin, in the same transaction as the Telegram invalidation, and audits
 * each (label and language only: never the endpoint or keys).
 */
async function removePushSubscriptions(tx: Tx, userId: string, reason: string, request: AccountActionRequest) {
  for (const device of await pushSubscriptions.deleteAllForAdmin(tx, userId)) {
    await insertAuditEvent(tx, {
      actorUserId: request.actor.userId,
      action: "admin_push_subscription.delete",
      entityType: "admin_push_subscription",
      entityId: device.id,
      outcome: "success",
      changeSummary: { adminId: userId, deviceLabel: device.deviceLabel, localeScope: device.localeScope, reason },
      correlationId: request.context.correlationId ?? null,
    });
  }
}

/**
 * Disables an account in one transaction: it can no longer sign in, every session is revoked so
 * access ends with the next request, an active admin Telegram binding is invalidated, and `user.disable`
 * is audited. Roles are kept. Accounts are never deleted in v1.
 */
export async function disableAccount(userId: string, deps: { db: Db; now: () => Date }, request: AccountActionRequest): Promise<void> {
  await auditedTransaction(deps.db, request.context, async (tx) => {
    const account = await lockForStatusChange(tx, userId, request, "active");
    const at = deps.now();
    await users.setStatus(tx, userId, "disabled");
    const sessionsRevoked = await revokeAllSessions(userId, "account_disabled", { db: tx, now: deps.now });
    await invalidateTelegramBinding(tx, userId, "account_disabled", request, at);
    await removePushSubscriptions(tx, userId, "account_disabled", request);
    return {
      result: undefined,
      audit: {
        action: "user.disable",
        entityType: "user",
        entityId: userId,
        reason: request.reason,
        changeSummary: { userId, wasAdmin: account.isAdmin, heldSuper: account.holdsSuper, sessionsRevoked },
      },
    };
  });
}

/**
 * Re-enables a disabled account and audits `user.enable`. No session is restored (the person signs
 * in again), the Telegram binding stays invalidated until verified again, and the roles the account
 * kept give an admin access back.
 */
export async function enableAccount(userId: string, deps: { db: Db }, request: AccountActionRequest): Promise<void> {
  await auditedTransaction(deps.db, request.context, async (tx) => {
    await lockForStatusChange(tx, userId, request, "disabled");
    await users.setStatus(tx, userId, "active");
    return { result: undefined, audit: { action: "user.enable", entityType: "user", entityId: userId, reason: request.reason, changeSummary: { userId } } };
  });
}

/**
 * Removes every role from an admin in one transaction: every session is revoked (so the person's next
 * admin call is a 401 and the panel shows "session ended"), the Telegram binding is invalidated, and
 * `user.demote` is audited. The account stays, as a shopper; a disabled admin may be demoted.
 */
export async function demoteAccount(userId: string, deps: { db: Db; now: () => Date }, request: AccountActionRequest): Promise<void> {
  await auditedTransaction(deps.db, request.context, async (tx) => {
    await lockProtectedAccount(tx, userId, request);
    const held = await adminUsers.rolesOfUsers(tx, [userId]);
    if (held.length === 0) throw invalidTransition();
    const at = deps.now();
    await adminUsers.removeUserRoles(tx, userId, held.map((role) => role.id));
    const sessionsRevoked = await revokeAllSessions(userId, "admin_demoted", { db: tx, now: deps.now });
    await invalidateTelegramBinding(tx, userId, "admin_demoted", request, at);
    await removePushSubscriptions(tx, userId, "admin_demoted", request);
    return {
      result: undefined,
      audit: {
        action: "user.demote",
        entityType: "user",
        entityId: userId,
        reason: request.reason,
        changeSummary: { removedRoles: held.map((role) => role.id), sessionsRevoked },
      },
    };
  });
}
