import { eq } from "drizzle-orm";
import type { Executor } from "../database/types";
import { adminDashboardPreferences, type AdminDashboardPreferencesRow } from "../database/schema";

/** The admin's own preferences row, or undefined when none was ever stored (every default applies). */
export async function findPreferences(db: Executor, adminUserId: string): Promise<AdminDashboardPreferencesRow | undefined> {
  const [row] = await db.select().from(adminDashboardPreferences).where(eq(adminDashboardPreferences.adminUserId, adminUserId)).limit(1);
  return row;
}
