import type { Db } from "../database/types";
import * as users from "../repositories/users.repository";
import { DomainError } from "../utils/domain-errors";
import { revokeAllSessions } from "./session.service";

/**
 * Disables an account and revokes all of its sessions in one transaction, so access ends with the
 * next request. The default admin can never be disabled; accounts are never deleted in v1.
 * Callers (the admin accounts workflow) authorize the actor first.
 */
export async function disableAccount(userId: string, deps: { db: Db; now: () => Date }): Promise<void> {
  await deps.db.transaction(async (tx) => {
    const account = await users.findAccessById(tx, userId);
    if (!account) throw new DomainError(404, "Not Found", "not_found");
    if (account.isDefaultAdmin) throw new DomainError(409, "Conflict", "default_admin_protected");
    await users.setStatus(tx, userId, "disabled");
    await revokeAllSessions(userId, "account_disabled", { db: tx, now: deps.now });
  });
}
