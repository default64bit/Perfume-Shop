import type { PermissionKey } from "./permissions";

/**
 * Range preset keys shared by the Reports URL, the Dashboard module ranges and the analytics API
 * (`.specs/admin-analytics/spec.md` "Range keys"). Report and strip keys join this file with their slices.
 */
export const RANGE_PRESET_KEYS = ["today", "yesterday", "last-7-days", "last-30-days", "last-90-days", "this-week", "this-month", "last-month", "this-year"] as const;
export type RangePresetKey = (typeof RANGE_PRESET_KEYS)[number];

/** The six ranges a Dashboard module may offer (`.specs/admin-dashboard/spec.md` "Ranges"). */
export const MODULE_RANGE_KEYS = ["today", "yesterday", "last-7-days", "last-30-days", "this-month", "last-month"] as const satisfies readonly RangePresetKey[];
export type ModuleRangeKey = (typeof MODULE_RANGE_KEYS)[number];

/**
 * The Reports page's reports (`.specs/admin-analytics/spec.md` "Report contents", "Reports permissions"). Keys join this
 * list as their slices land. Every report needs `view-analytics` plus its own source key.
 */
export const REPORT_KEYS = ["sales"] as const;
export type ReportKey = (typeof REPORT_KEYS)[number];

/** The source key a report needs besides `view-analytics`. */
export const REPORT_PERMISSIONS: Record<ReportKey, PermissionKey> = { sales: "view-orders" };
export const REPORT_ANALYTICS_PERMISSION = "view-analytics" satisfies PermissionKey;

export const isReportKey = (value: unknown): value is ReportKey => typeof value === "string" && (REPORT_KEYS as readonly string[]).includes(value);

/** The reports an admin may open, in order. */
export const allowedReports = (has: (key: PermissionKey) => boolean): ReportKey[] =>
  has(REPORT_ANALYTICS_PERMISSION) ? REPORT_KEYS.filter((key) => has(REPORT_PERMISSIONS[key])) : [];
