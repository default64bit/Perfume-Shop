import { eq, sql } from "drizzle-orm";
import type { Executor } from "../database/types";
import { adminDashboardPreferences, type AdminDashboardPreferencesRow } from "../database/schema";

/** The admin's own preferences row, or undefined when none was ever stored (every default applies). */
export async function findPreferences(db: Executor, adminUserId: string): Promise<AdminDashboardPreferencesRow | undefined> {
  const [row] = await db.select().from(adminDashboardPreferences).where(eq(adminDashboardPreferences.adminUserId, adminUserId)).limit(1);
  return row;
}

/**
 * Saves one module's range at once. A missing row is created with every other default. Only `ranges` and
 * `updated_at` change: the arrangement and its Save version are untouched, so a later Save never conflicts.
 */
export async function upsertRange(db: Executor, adminUserId: string, moduleKey: string, range: string): Promise<void> {
  await db
    .insert(adminDashboardPreferences)
    .values({ adminUserId, ranges: { [moduleKey]: range } })
    .onConflictDoUpdate({
      target: adminDashboardPreferences.adminUserId,
      set: { ranges: sql`${adminDashboardPreferences.ranges} || jsonb_build_object(${moduleKey}::text, ${range}::text)`, updatedAt: sql`now()` },
    });
}
