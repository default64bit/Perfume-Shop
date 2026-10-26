import type { Db } from "../database/types";
import { ADMIN_PAGE_SIZE, pageOffset } from "../../shared/schemas/admin-list";
import type { AdminUserDetail, AdminUserList, AdminUserPage, AdminUserRow, UserListQuery, UserNamesBody } from "../../shared/schemas/admin-users";
import { normalizeIranianMobile } from "../../shared/utils/phone";
import { normalizeSearchText } from "../../shared/utils/search-normalize";
import * as repository from "../repositories/admin-users.repository";
import * as accounts from "../repositories/users.repository";
import { containsPattern } from "../repositories/search.repository";
import { DomainError } from "../utils/domain-errors";
import { disableAccount, enableAccount } from "./account-access.service";
import { auditedTransaction, type AuditContext } from "./admin-audit.service";
import type { AdminActor } from "./authorization";

export interface AdminUserDeps {
  db: Db;
  now?: () => Date;
}

const notFound = () => new DomainError(404, "Not Found", "not_found");

/**
 * The search box is one field with two meanings (admin-users spec): an Iranian mobile number is an
 * exact phone match across every account; anything else is a normalized contains-match on the given
 * and family names.
 */
export function classifyUserSearch(q: string | undefined): { phoneE164?: string; namePattern?: string } {
  if (!q) return {};
  const phoneE164 = normalizeIranianMobile(q);
  if (phoneE164) return { phoneE164 };
  const normalized = normalizeSearchText(q);
  return normalized ? { namePattern: containsPattern(normalized) } : {};
}

function toRow(record: repository.UserRecord, roles: repository.RoleOfUser[]): AdminUserRow {
  return {
    id: record.id,
    givenName: record.givenName,
    familyName: record.familyName,
    phoneE164: record.phoneE164,
    status: record.status,
    isAdmin: record.isAdmin,
    isDefaultAdmin: record.isDefaultAdmin,
    isSelf: record.isSelf,
    roles: roles.filter((role) => role.userId === record.id).map(({ id, name, isSuper }) => ({ id, name, isSuper })),
    createdAt: record.createdAt.toISOString(),
    lastActiveAt: record.lastActiveAt?.toISOString() ?? null,
  };
}

/** The admin Users list (admin-users spec): every account, newest first, 20 per page. A read: nothing is written or audited. */
export async function listAdminUsers({ db }: AdminUserDeps, actorId: string, query: UserListQuery): Promise<AdminUserList> {
  const { rows, total } = await repository.listUsers(
    db,
    actorId,
    { ...classifyUserSearch(query.q), type: query.type, status: query.status, roleId: query.role },
    { offset: pageOffset(query.page), limit: ADMIN_PAGE_SIZE },
  );
  const roles = await repository.rolesOfUsers(db, rows.map((row) => row.id));
  return { items: rows.map((row) => toRow(row, roles)), total, page: query.page, pageSize: ADMIN_PAGE_SIZE };
}

/** One account: the list item plus its number of active sessions. An unknown id is a 404. */
export async function getAdminUser({ db, now = () => new Date() }: AdminUserDeps, actorId: string, id: string): Promise<AdminUserDetail> {
  const record = await repository.findUser(db, actorId, id);
  if (!record) throw notFound();
  const [roles, activeSessionCount] = await Promise.all([repository.rolesOfUsers(db, [id]), repository.countActiveSessions(db, id, now())]);
  return { ...toRow(record, roles), activeSessionCount };
}

/** The user page's read: the account plus whether the viewer holds super (their `isSuper` is read per request by the guard). */
export async function getAdminUserPage(deps: AdminUserDeps, actor: Pick<AdminActor, "userId" | "isSuper">, id: string): Promise<AdminUserPage> {
  return { ...(await getAdminUser(deps, actor.userId, id)), viewerIsSuper: actor.isSuper };
}

/**
 * Edits the two names only (the phone belongs to its owner). A save that changes nothing writes no
 * audit event; otherwise `user.update` records which fields changed, never their values. Works on
 * any account, the default admin's and one's own included.
 */
export async function updateUserNames(deps: AdminUserDeps, context: AuditContext, id: string, names: UserNamesBody): Promise<AdminUserDetail> {
  await auditedTransaction(deps.db, context, async (tx) => {
    const current = await repository.lockUser(tx, id);
    if (!current) throw notFound();
    const fields = (["givenName", "familyName"] as const).filter((field) => current[field] !== names[field]);
    if (fields.length === 0) return { result: undefined, audit: null };
    await accounts.updateNames(tx, id, names);
    return { result: undefined, audit: { action: "user.update", entityType: "user", entityId: id, changeSummary: { fields } } };
  });
  return getAdminUser(deps, context.actorUserId, id);
}

type StatusActor = Pick<AdminActor, "userId" | "isSuper">;

/** Disables an account with an internal reason (admin-users spec); answers the account as it is now. */
export async function disableUser(deps: AdminUserDeps, actor: StatusActor, context: AuditContext, id: string, reason: string): Promise<AdminUserDetail> {
  await disableAccount(id, { db: deps.db, now: deps.now ?? (() => new Date()) }, { actor, context, reason });
  return getAdminUser(deps, actor.userId, id);
}

/** Re-enables a disabled account with an internal reason; answers the account as it is now. */
export async function enableUser(deps: AdminUserDeps, actor: StatusActor, context: AuditContext, id: string, reason: string): Promise<AdminUserDetail> {
  await enableAccount(id, { db: deps.db }, { actor, context, reason });
  return getAdminUser(deps, actor.userId, id);
}
