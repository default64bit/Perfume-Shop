import type { Db } from "../database/types";
import type { PermissionKey } from "../../shared/constants/permissions";
import type { AdminUserDetail, UserCreateBody } from "../../shared/schemas/admin-users";
import * as repository from "../repositories/admin-users.repository";
import * as accounts from "../repositories/users.repository";
import { DomainError, accountDisabled, lastRole, ownAccount, phoneInUse, superRequired, validationFailed } from "../utils/domain-errors";
import { demoteAccount } from "./account-access.service";
import { auditedTransaction, type AuditContext } from "./admin-audit.service";
import { getAdminUser } from "./admin-users.service";
import type { AdminActor } from "./authorization";

export interface AccessDeps {
  db: Db;
  now?: () => Date;
}

/** The acting admin: who they are, whether they hold super, and which keys they hold (for rules that depend on the account's state). */
type AccessActor = Pick<AdminActor, "userId" | "isSuper" | "has">;

const forbidden = () => new DomainError(403, "Forbidden", "forbidden");
const unknownRoles = () => validationFailed({ roleIds: ["unknown"] });
const hasAll = (actor: AccessActor, keys: readonly PermissionKey[]) => keys.every((key) => actor.has(key));
const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((id) => b.includes(id));

/** The pg error code of a driver error, whether it arrives bare or wrapped by Drizzle. */
function pgCode(error: unknown): string | undefined {
  const candidate = error as { code?: string; cause?: { code?: string } } | null;
  return candidate?.code ?? candidate?.cause?.code;
}

/**
 * Share-locks the roles about to be assigned (so a concurrent role delete waits and then finds a
 * holder, or has already removed the role and the assignment finds it gone) and refuses an unknown
 * role or `super` from a non-super actor.
 */
async function lockAssignableRoles(tx: Parameters<typeof repository.lockRolesShared>[0], actor: AccessActor, roleIds: string[]) {
  const found = await repository.lockRolesShared(tx, roleIds);
  if (found.length !== roleIds.length) throw unknownRoles();
  if (found.some((role) => role.isSuper) && !actor.isSuper) throw superRequired();
  return found;
}

/**
 * Creates a shopper, or an admin when roles are given (admin-users spec). Roles need `promote-admins`
 * and `manage-roles` as well as `create-users` (the handler checks the last), and `super` needs a super
 * actor. No code or SMS is sent and no phone is marked verified: that happens at the person's first
 * sign-in. An existing phone answers `409 phone_in_use` with that account's id.
 */
export async function createUser(deps: AccessDeps, actor: AccessActor, context: AuditContext, body: UserCreateBody): Promise<AdminUserDetail> {
  const roleIds = body.roleIds ?? [];
  if (roleIds.length > 0 && !hasAll(actor, ["promote-admins", "manage-roles"])) throw forbidden();
  try {
    const id = await auditedTransaction(deps.db, context, async (tx) => {
      await lockAssignableRoles(tx, actor, roleIds);
      const existing = await accounts.findByPhone(tx, body.phone);
      if (existing) throw phoneInUse(existing.id);
      const created = await repository.insertUser(tx, { phoneE164: body.phone, givenName: body.givenName, familyName: body.familyName });
      await repository.addUserRoles(tx, created, roleIds, actor.userId);
      return {
        result: created,
        audit: {
          action: "user.create",
          entityType: "user",
          entityId: created,
          changeSummary: { userId: created, ...(roleIds.length > 0 ? { roles: roleIds } : {}), names: body.givenName === undefined ? "absent" : "present" },
        },
      };
    });
    return await getAdminUser(deps, actor.userId, id);
  } catch (error) {
    // Two creations of one phone at once: the unique index decides, and the loser gets the same answer.
    if (pgCode(error) === "23505") {
      const winner = await accounts.findByPhone(deps.db, body.phone);
      if (winner) throw phoneInUse(winner.id);
    }
    throw error;
  }
}

/**
 * Sets the whole set of roles an account holds. From no role it is a promotion (`promote-admins` as
 * well as `manage-roles`; never a disabled account; at least one role; `user.promote`). Otherwise it
 * is a role edit (`user.roles` with the difference): an empty set is `422 last_role` (demote instead),
 * and a save that changes nothing writes nothing. Never on one's own account; any change to a super
 * account and any grant of `super` needs a super actor; the default admin keeps `super`. Sessions are
 * not revoked: the next request reads the new roles.
 */
export async function setUserRoles(deps: AccessDeps, actor: AccessActor, context: AuditContext, id: string, roleIds: string[]): Promise<AdminUserDetail> {
  await auditedTransaction(deps.db, context, async (tx) => {
    const account = await repository.lockUser(tx, id);
    if (!account) throw new DomainError(404, "Not Found", "not_found");
    if (id === actor.userId) throw ownAccount();
    const found = await lockAssignableRoles(tx, actor, roleIds);
    const held = await repository.rolesOfUsers(tx, [id]);
    if (account.holdsSuper && !actor.isSuper) throw superRequired();

    if (held.length === 0) {
      if (!hasAll(actor, ["promote-admins", "manage-roles"])) throw forbidden();
      if (account.status === "disabled") throw accountDisabled();
      if (roleIds.length === 0) throw validationFailed({ roleIds: ["required"] });
      await repository.addUserRoles(tx, id, roleIds, actor.userId);
      return { result: undefined, audit: { action: "user.promote", entityType: "user", entityId: id, changeSummary: { roles: roleIds } } };
    }

    if (roleIds.length === 0) throw lastRole();
    if (account.isDefaultAdmin && account.holdsSuper && !found.some((role) => role.isSuper)) throw new DomainError(409, "Conflict", "default_admin_protected");
    const before = held.map((role) => role.id);
    if (sameSet(before, roleIds)) return { result: undefined, audit: null };
    const added = roleIds.filter((roleId) => !before.includes(roleId));
    const removed = before.filter((roleId) => !roleIds.includes(roleId));
    await repository.removeUserRoles(tx, id, removed);
    await repository.addUserRoles(tx, id, added, actor.userId);
    return { result: undefined, audit: { action: "user.roles", entityType: "user", entityId: id, changeSummary: { added, removed } } };
  });
  return getAdminUser(deps, actor.userId, id);
}

/** Removes every role from an admin with an internal reason (admin-users spec "Demoting"); answers the account as it is now, a shopper. */
export async function demoteUser(deps: AccessDeps, actor: AccessActor, context: AuditContext, id: string, reason: string): Promise<AdminUserDetail> {
  await demoteAccount(id, { db: deps.db, now: deps.now ?? (() => new Date()) }, { actor, context, reason });
  return getAdminUser(deps, actor.userId, id);
}
