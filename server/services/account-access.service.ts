import type { Db, Tx } from "../database/types";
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
 * Locks the account row and applies the rules every status change shares (admin-accounts spec), in
 * this order: unknown id, the default admin, one's own account, a super account for a non-super
 * actor, and an account already in the wanted state. The caller authorized the permission.
 */
async function lockForStatusChange(tx: Tx, userId: string, request: AccountActionRequest, from: "active" | "disabled") {
  const account = await adminUsers.lockUser(tx, userId);
  if (!account) throw new DomainError(404, "Not Found", "not_found");
  if (account.isDefaultAdmin) throw new DomainError(409, "Conflict", "default_admin_protected");
  if (userId === request.actor.userId) throw ownAccount();
  if (account.holdsSuper && !request.actor.isSuper) throw superRequired();
  if (account.status !== from) throw invalidTransition();
  return account;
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
    const bindingId = await telegramBindings.invalidateActiveForAdmin(tx, userId, "account_disabled", at);
    if (bindingId) {
      // The row names the binding and the reason only: no phone, no Telegram payload.
      await insertAuditEvent(tx, {
        actorUserId: request.actor.userId,
        action: "telegram-binding.invalidate",
        entityType: "admin_telegram_binding",
        entityId: bindingId,
        outcome: "success",
        changeSummary: { reason: "account_disabled" },
        correlationId: request.context.correlationId ?? null,
      });
    }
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
