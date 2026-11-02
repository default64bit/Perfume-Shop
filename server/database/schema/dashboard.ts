import { sql } from "drizzle-orm";
import { check, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { timestamptz, updatedAt } from "./_helpers";
import { users } from "./identity";

// One row per admin (`.specs/admin-dashboard/spec.md` "Dashboard layout storage"). A missing row means every
// default applies; a null `arrangement` means the computed default. Layout, range and Chart style changes are
// personal preferences: not audited and never purged (accounts are never deleted in v1).
export const adminDashboardPreferences = pgTable(
  "admin_dashboard_preferences",
  {
    adminUserId: uuid()
      .primaryKey()
      .references(() => users.id, { onDelete: "restrict" }),
    /** `{ version: 1, modules: [{ key, width, fill }] }`, or null for the computed default. */
    arrangement: jsonb(),
    /** The chosen range per module key; Needs attention never appears. */
    ranges: jsonb()
      .notNull()
      .default(sql`'{}'::jsonb`),
    chartStyle: text().notNull().default("soft"),
    /** The version used for the Save conflict check; a range change never touches it. */
    arrangementUpdatedAt: timestamptz(),
    updatedAt: updatedAt(),
  },
  (t) => [check("admin_dashboard_preferences_chart_style", sql`${t.chartStyle} IN ('soft', 'glow', 'pro')`)],
);

export type AdminDashboardPreferencesRow = typeof adminDashboardPreferences.$inferSelect;
