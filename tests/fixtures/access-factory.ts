import { PERMISSION_KEYS, SUPER_ROLE_NAME, type PermissionKey } from "../../shared/constants/permissions";
import type { Query } from "./review-factory";

export interface UserOptions {
  givenName?: string | null;
  familyName?: string | null;
  /** Canonical `+989...`; unique per factory when omitted. */
  phone?: string;
  status?: "active" | "disabled";
  createdAt?: Date;
  /** Marks the one default admin (the account that can never be disabled or demoted). */
  isDefaultAdmin?: boolean;
}

export interface RoleOptions {
  name?: string;
  permissions?: readonly PermissionKey[];
}

/**
 * Account and role test data (admin-users and admin-roles specs): shoppers, admins holding one or more
 * roles, the super role with every key, and the default admin. Phone numbers are unique per factory.
 * Permission rows are created on demand, since a migrated-only test database has no seeded catalog.
 */
export function createAccessFactory(q: Query) {
  let phones = 0;
  let roleCount = 0;

  /** A shopper account: verified phone, optional names, no roles. */
  async function user(options: UserOptions = {}) {
    phones += 1;
    const phone = options.phone ?? `+98916${String(phones).padStart(7, "0")}`;
    const rows = await q(
      "INSERT INTO users (phone_e164, phone_verified_at, given_name, family_name, status, is_default_admin, created_at) VALUES ($1, now(), $2, $3, $4, $5, $6) RETURNING id",
      [phone, options.givenName ?? null, options.familyName ?? null, options.status ?? "active", options.isDefaultAdmin ?? false, options.createdAt ?? new Date()],
    );
    return { id: rows[0]!.id as string, phone };
  }

  async function ensurePermissions(keys: readonly PermissionKey[]) {
    for (const key of keys) await q("INSERT INTO permissions (key) VALUES ($1) ON CONFLICT DO NOTHING", [key]);
  }

  /** A custom (non-super) role holding the given permission keys. */
  async function role(options: RoleOptions = {}) {
    roleCount += 1;
    const name = options.name ?? `Factory role ${roleCount}`;
    const permissions = options.permissions ?? [];
    await ensurePermissions(permissions);
    const rows = await q("INSERT INTO roles (name) VALUES ($1) RETURNING id", [name]);
    const id = rows[0]!.id as string;
    for (const key of permissions) await q("INSERT INTO role_permissions (role_id, permission_key) VALUES ($1, $2)", [id, key]);
    return { id, name, permissions: [...permissions] };
  }

  /** The super role with every catalog key; created once, then reused (inserts only, so the protection trigger never objects). */
  async function superRole() {
    await ensurePermissions(PERMISSION_KEYS);
    await q("INSERT INTO roles (name, is_super) VALUES ($1, true) ON CONFLICT DO NOTHING", [SUPER_ROLE_NAME]);
    const rows = await q("SELECT id FROM roles WHERE is_super");
    const id = rows[0]!.id as string;
    for (const key of PERMISSION_KEYS) await q("INSERT INTO role_permissions (role_id, permission_key) VALUES ($1, $2) ON CONFLICT DO NOTHING", [id, key]);
    return { id, name: SUPER_ROLE_NAME };
  }

  async function assign(userId: string, roleId: string, assignedBy: string | null = null) {
    await q("INSERT INTO user_roles (user_id, role_id, assigned_by) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", [userId, roleId, assignedBy]);
  }

  /** An admin: an account holding the given roles, or one new custom role with the given permission keys. */
  async function admin(options: UserOptions & { roles?: readonly string[]; permissions?: readonly PermissionKey[] } = {}) {
    const account = await user(options);
    const roleIds = options.roles ? [...options.roles] : [(await role({ permissions: options.permissions ?? [] })).id];
    for (const roleId of roleIds) await assign(account.id, roleId);
    return { ...account, roleIds };
  }

  /** A super admin: an account holding the super role. */
  async function superAdmin(options: UserOptions = {}) {
    return admin({ ...options, roles: [(await superRole()).id] });
  }

  /** The default admin: a super admin flagged as the account that can never be disabled or demoted. */
  async function defaultAdmin(options: UserOptions = {}) {
    return superAdmin({ ...options, isDefaultAdmin: true });
  }

  return { user, role, superRole, assign, admin, superAdmin, defaultAdmin };
}
