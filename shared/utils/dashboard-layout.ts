import { DASHBOARD_MODULES, DASHBOARD_MODULE_LIMIT, DASHBOARD_WIDTHS, NEEDS_ATTENTION_KEY, NEEDS_ATTENTION_ROWS, dashboardModule, needsAttentionRowPermission, type DashboardWidth } from "../constants/dashboard-modules";
import type { PermissionKey } from "../constants/permissions";

/** One module of a layout: where it sits is its place in the list. */
export interface DashboardLayoutEntry {
  key: string;
  width: DashboardWidth;
  fill: boolean;
}

export type HasPermission = (key: PermissionKey) => boolean;

/** Needs attention shows when at least one of its rows is allowed; every other module needs its one key. */
export function isModuleVisible(key: string, has: HasPermission): boolean {
  const definition = dashboardModule(key);
  if (!definition) return false;
  if (key === NEEDS_ATTENTION_KEY) return NEEDS_ATTENTION_ROWS.some((row) => has(needsAttentionRowPermission(row)));
  return definition.permission !== null && has(definition.permission);
}

/** The computed default layout (registry order, default widths, Fill off). Hidden modules are not skipped here; use `visibleEntries`. */
export function defaultLayout(): DashboardLayoutEntry[] {
  return DASHBOARD_MODULES.filter((module) => module.inDefaultLayout).map((module) => ({ key: module.key, width: module.defaultWidth, fill: false }));
}

/** Keeps the modules the admin may see, in order: an admin with few permissions gets the same list with the rest skipped. */
export const visibleEntries = (entries: readonly DashboardLayoutEntry[], has: HasPermission): DashboardLayoutEntry[] => entries.filter((entry) => isModuleVisible(entry.key, has));

const isWidth = (value: unknown): value is DashboardWidth => typeof value === "string" && (DASHBOARD_WIDTHS as readonly string[]).includes(value);

/**
 * Repairs a stored arrangement document in memory, leniently and never failing (`.specs/admin-dashboard/spec.md`
 * "Validation"): unknown keys are dropped, the first of any duplicates is kept, a width the module no longer
 * offers becomes the module's default, Needs attention is put first (added with its default width when
 * missing) and the list is capped. Anything that is not a version-1 document repairs to the default layout.
 * The repair is written only on the admin's next Save.
 */
export function repairLayout(stored: unknown): DashboardLayoutEntry[] {
  const modules = typeof stored === "object" && stored !== null && (stored as { version?: unknown }).version === 1 ? (stored as { modules?: unknown }).modules : null;
  if (!Array.isArray(modules)) return defaultLayout();
  const seen = new Set<string>();
  const repaired: DashboardLayoutEntry[] = [];
  for (const raw of modules) {
    const entry = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
    const definition = typeof entry.key === "string" ? dashboardModule(entry.key) : undefined;
    if (!definition || seen.has(definition.key)) continue;
    seen.add(definition.key);
    repaired.push({ key: definition.key, width: isWidth(entry.width) && definition.widths.includes(entry.width) ? entry.width : definition.defaultWidth, fill: entry.fill === true });
  }
  const attention = repaired.find((entry) => entry.key === NEEDS_ATTENTION_KEY);
  const rest = repaired.filter((entry) => entry.key !== NEEDS_ATTENTION_KEY);
  const first = attention ?? { key: NEEDS_ATTENTION_KEY, width: dashboardModule(NEEDS_ATTENTION_KEY)!.defaultWidth, fill: false };
  return [first, ...rest].slice(0, DASHBOARD_MODULE_LIMIT);
}
