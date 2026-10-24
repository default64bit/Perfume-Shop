import type { Db } from "../database/types";
import { ADMIN_PAGE_SIZE, pageOffset } from "../../shared/schemas/admin-list";
import type { AdminUserDetail, AdminUserList, AdminUserRow, UserListQuery } from "../../shared/schemas/admin-users";
import { normalizeIranianMobile } from "../../shared/utils/phone";
import { normalizeSearchText } from "../../shared/utils/search-normalize";
import * as repository from "../repositories/admin-users.repository";
import { containsPattern } from "../repositories/search.repository";
import { DomainError } from "../utils/domain-errors";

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
