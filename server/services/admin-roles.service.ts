import type { Db, Tx } from "../database/types";
import { PERMISSION_KEYS, type PermissionKey } from "../../shared/constants/permissions";
import { ADMIN_PAGE_SIZE, pageOffset } from "../../shared/schemas/admin-list";
import type { AdminRoleDetail, AdminRoleList, AdminRoleRow, RoleCreateBody, RoleListQuery, RoleOptionList, RoleSaveBody } from "../../shared/schemas/admin-roles";
import { missingPrerequisites } from "../../shared/utils/permission-prerequisites";
import * as repository from "../repositories/admin-roles.repository";
import { containsPattern } from "../repositories/search.repository";
import { DomainError, duplicateName, inUse, permissionPrerequisites, staleVersion, superRoleProtected, validationFailed } from "../utils/domain-errors";
import { auditedTransaction, type AuditContext } from "./admin-audit.service";

export interface RoleDeps {
  db: Db;
}

const notFound = () => new DomainError(404, "Not Found", "not_found");

/** The pg error code of a driver error, whether it arrives bare or wrapped by Drizzle. */
function pgCode(error: unknown): string | undefined {
  const candidate = error as { code?: string; cause?: { code?: string } } | null;
  return candidate?.code ?? candidate?.cause?.code;
}

const fullName = (givenName: string | null, familyName: string | null) => [givenName, familyName].map((part) => part?.trim()).filter(Boolean).join(" ") || null;
/** Permission keys in catalog order, so a role reads the same everywhere. */
const inCatalogOrder = (keys: Iterable<string>) => {
  const held = new Set(keys);
  return PERMISSION_KEYS.filter((key) => held.has(key));
};

const toRow = (record: repository.RoleRecord): AdminRoleRow => ({
  id: record.id,
  name: record.name,
  isSuper: record.isSuper,
  permissionCount: record.permissionCount,
  memberCount: record.memberCount,
  updatedAt: record.updatedAt.toISOString(),
});

/** The admin Roles list (admin-roles spec): the super role first, then by name, 20 per page. */
export async function listAdminRoles({ db }: RoleDeps, query: RoleListQuery): Promise<AdminRoleList> {
  const { rows, total } = await repository.listRoles(db, { pattern: query.q ? containsPattern(query.q) : undefined }, { offset: pageOffset(query.page), limit: ADMIN_PAGE_SIZE });
  return { items: rows.map(toRow), total, page: query.page, pageSize: ADMIN_PAGE_SIZE };
}

/** Every role, for the Users list's Role filter: open to `view-users` as well as `view-roles`, since the list already names each person's roles. */
export const listRoleOptions = async ({ db }: RoleDeps, viewerIsSuper: boolean): Promise<RoleOptionList> => ({ items: await repository.listRoleOptions(db), viewerIsSuper });

async function detailOf(db: Db | Tx, id: string, actorId?: string): Promise<AdminRoleDetail> {
  const record = await repository.findRole(db, id);
  if (!record) throw notFound();
  const [keys, members, access] = await Promise.all([
    repository.permissionKeysOf(db, id),
    repository.membersOf(db, id),
    actorId ? repository.actorRoleAccess(db, actorId, id) : Promise.resolve({ holds: false, viaOtherRoles: [] as string[] }),
  ]);
  const permissions = inCatalogOrder(keys);
  const elsewhere = new Set(access.viaOtherRoles);
  return {
    ...toRow(record),
    permissions,
    members: members.map((member) => ({ id: member.id, name: fullName(member.givenName, member.familyName), phoneE164: member.phoneE164 })),
    heldByYou: access.holds,
    exclusiveToYou: access.holds ? permissions.filter((key) => !elsewhere.has(key)) : [],
  };
}

/**
 * One role with its permissions (catalog order) and its members (name and phone). With the requesting
 * admin's id it also says whether they hold the role and which of its permissions they hold only
 * through it, which the editor needs for its "Remove your own access?" confirm.
 */
export const getAdminRole = ({ db }: RoleDeps, id: string, actorId?: string): Promise<AdminRoleDetail> => detailOf(db, id, actorId);

/** A role must hold the prerequisites of everything it holds; the server never adds keys silently. */
function assertPrerequisites(keys: readonly PermissionKey[]) {
  const missing = missingPrerequisites(keys);
  if (missing.length > 0) throw permissionPrerequisites(missing);
}

/** The pg errors a role write can hit, as the answers the API gives. */
function translate(error: unknown): never {
  const code = pgCode(error);
  if (code === "23505") throw duplicateName("name");
  if (code === "23503") throw validationFailed({ permissions: ["unknown"] }); // a key the catalog has not seeded yet
  throw error;
}

/** Creates a role. The unique index on `lower(btrim(name))` decides duplicates, so a race gets the same answer. */
export async function createRole(deps: RoleDeps, context: AuditContext, body: RoleCreateBody): Promise<AdminRoleDetail> {
  assertPrerequisites(body.permissions);
  try {
    const id = await auditedTransaction(deps.db, context, async (tx) => {
      const created = await repository.insertRole(tx, body.name);
      await repository.addPermissions(tx, created, body.permissions);
      return { result: created, audit: { action: "role.create", entityType: "role", entityId: created, changeSummary: { name: body.name, permissions: inCatalogOrder(body.permissions) } } };
    });
    return await detailOf(deps.db, id, context.actorUserId);
  } catch (error) {
    return translate(error);
  }
}

/** Locks the role, refusing the super role, and checks the version the admin loaded. */
async function lockedAt(tx: Tx, id: string, expectedUpdatedAt: string) {
  const record = await repository.lockRole(tx, id);
  if (!record) throw notFound();
  if (record.isSuper) throw superRoleProtected();
  if (new Date(expectedUpdatedAt).getTime() !== record.updatedAt.getTime()) throw staleVersion((await detailOf(tx, id)) as unknown as Record<string, unknown>);
  return record;
}

/**
 * Saves a role: the name and the whole permission set, which must hold every prerequisite. The super
 * role cannot be changed at all. Only the difference is written, and a save that changes nothing
 * writes nothing, moves no version and leaves no audit event.
 */
export async function saveRole(deps: RoleDeps, context: AuditContext, id: string, body: RoleSaveBody): Promise<AdminRoleDetail> {
  assertPrerequisites(body.permissions);
  try {
    await auditedTransaction(deps.db, context, async (tx) => {
      const current = await lockedAt(tx, id, body.expectedUpdatedAt);
      const before = new Set(await repository.permissionKeysOf(tx, id));
      const after = new Set<string>(body.permissions);
      const added = inCatalogOrder([...after].filter((key) => !before.has(key)));
      const removed = inCatalogOrder([...before].filter((key) => !after.has(key)));
      const renamed = current.name !== body.name;
      if (!renamed && added.length === 0 && removed.length === 0) return { result: undefined, audit: null };
      await repository.removePermissions(tx, id, removed);
      await repository.addPermissions(tx, id, added);
      await repository.touchRole(tx, id, body.name);
      return {
        result: undefined,
        audit: { action: "role.update", entityType: "role", entityId: id, changeSummary: { ...(renamed ? { name: { from: current.name, to: body.name } } : {}), added, removed } },
      };
    });
  } catch (error) {
    return translate(error);
  }
  return detailOf(deps.db, id, context.actorUserId);
}

/** Deletes a role that no account holds (`409 in_use` with the member count otherwise). Its permission rows go with it. */
export async function deleteRole(deps: RoleDeps, context: AuditContext, id: string, expectedUpdatedAt: string): Promise<void> {
  try {
    await auditedTransaction(deps.db, context, async (tx) => {
      const current = await lockedAt(tx, id, expectedUpdatedAt);
      if (current.memberCount > 0) throw inUse(current.memberCount);
      const keys = await repository.permissionKeysOf(tx, id);
      await repository.deleteRoleRow(tx, id);
      return { result: undefined, audit: { action: "role.delete", entityType: "role", entityId: id, changeSummary: { name: current.name, permissions: inCatalogOrder(keys) } } };
    });
  } catch (error) {
    // A holder added after the member count was read: the foreign key still refuses.
    if (pgCode(error) === "23503") throw inUse();
    throw error;
  }
}
