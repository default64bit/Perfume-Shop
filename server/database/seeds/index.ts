import { eq, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { PERMISSION_KEYS, SUPER_ROLE_NAME } from "../../../shared/constants/permissions";
import * as schema from "../schema";

type Db = NodePgDatabase<typeof schema>;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export interface SeedEnv {
  DEFAULT_ADMIN_PHONE?: string;
  DEFAULT_ADMIN_GIVEN_NAME?: string;
  DEFAULT_ADMIN_FAMILY_NAME?: string;
}

export interface SeedReport {
  applied: string[];
  skipped: string[];
  warnings: string[];
}

// Immutable system data: the five global bottle sizes. Admins may later disable or change them; a completed
// seed version is never re-run, so those edits survive every later deploy.
const BOTTLE_SIZES_ML = [10, 20, 30, 50, 100];

/** Canonicalizes an Iranian mobile number to +989XXXXXXXXX, or returns null when it is not one. */
export function canonicalizeIranMobile(raw: string): string | null {
  const digits = raw
    .trim()
    .replace(/[\s()-]/g, "")
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)));
  const match = /^(?:\+98|0098|98|0)?(9\d{9})$/.exec(digits);
  return match ? `+98${match[1]}` : null;
}

// Runs on every seed run: only ever ADDS missing permissions and grants them to `super`. It never removes a
// permission or any admin-managed role assignment.
async function reconcilePermissionCatalog(tx: Tx) {
  await tx
    .insert(schema.permissions)
    .values(PERMISSION_KEYS.map((key) => ({ key })))
    .onConflictDoNothing();
  await tx
    .insert(schema.roles)
    .values({ name: SUPER_ROLE_NAME, isSuper: true })
    .onConflictDoNothing();
  const [superRole] = await tx.select().from(schema.roles).where(eq(schema.roles.isSuper, true));
  if (!superRole) throw new Error("super role is missing after seeding");
  await tx
    .insert(schema.rolePermissions)
    .values(PERMISSION_KEYS.map((permissionKey) => ({ roleId: superRole.id, permissionKey })))
    .onConflictDoNothing();
  return superRole;
}

async function seedBottleSizes(tx: Tx) {
  await tx
    .insert(schema.bottleSizes)
    .values(BOTTLE_SIZES_ML.map((sizeMl) => ({ sizeMl, enabled: true })))
    .onConflictDoNothing();
}

// Returns false (and does not record the version) when no default-admin phone is configured, so a later run with
// the variable set can still create the account.
async function seedDefaultAdmin(tx: Tx, superRoleId: string, env: SeedEnv, report: SeedReport) {
  const [existing] = await tx
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(eq(schema.users.isDefaultAdmin, true));
  if (existing) return true;
  if (!env.DEFAULT_ADMIN_PHONE?.trim()) {
    report.warnings.push("DEFAULT_ADMIN_PHONE is not set; no default admin was created.");
    return false;
  }
  const phone = canonicalizeIranMobile(env.DEFAULT_ADMIN_PHONE);
  if (!phone) throw new Error("DEFAULT_ADMIN_PHONE is not a valid Iranian mobile number");
  const [user] = await tx
    .insert(schema.users)
    .values({
      phoneE164: phone,
      givenName: env.DEFAULT_ADMIN_GIVEN_NAME?.trim() || null,
      familyName: env.DEFAULT_ADMIN_FAMILY_NAME?.trim() || null,
      isDefaultAdmin: true,
    })
    .onConflictDoUpdate({ target: schema.users.phoneE164, set: { isDefaultAdmin: true } })
    .returning({ id: schema.users.id });
  await tx
    .insert(schema.userRoles)
    .values({ userId: user!.id, roleId: superRoleId })
    .onConflictDoNothing();
  return true;
}

const VERSIONED_SEEDS: Array<{
  version: string;
  run: (tx: Tx, ctx: { superRoleId: string; env: SeedEnv; report: SeedReport }) => Promise<boolean>;
}> = [
  {
    version: "001-bottle-sizes",
    run: async (tx) => {
      await seedBottleSizes(tx);
      return true;
    },
  },
  {
    version: "002-default-admin",
    run: (tx, { superRoleId, env, report }) => seedDefaultAdmin(tx, superRoleId, env, report),
  },
];

/**
 * Applies the permission catalog reconciliation and every seed version that has not completed yet. Each step is
 * transactional and idempotent. Seeds never create products, brands, notes, occasions, reviews or FAQ rows, and
 * never touch delivery/gift-wrap fees.
 */
export async function runSeeds(db: Db, env: SeedEnv): Promise<SeedReport> {
  const report: SeedReport = { applied: [], skipped: [], warnings: [] };
  // Serialize concurrent seed runs (e.g. two deploys) on a transaction-scoped advisory lock.
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('perfume-shop-seed'))`);
    const superRole = await reconcilePermissionCatalog(tx);
    for (const seed of VERSIONED_SEEDS) {
      const [done] = await tx
        .select()
        .from(schema.seedVersions)
        .where(eq(schema.seedVersions.version, seed.version));
      if (done) {
        report.skipped.push(seed.version);
        continue;
      }
      const completed = await seed.run(tx, { superRoleId: superRole.id, env, report });
      if (completed) {
        await tx.insert(schema.seedVersions).values({ version: seed.version });
        report.applied.push(seed.version);
      }
    }
  });
  return report;
}
