import { MODULE_RANGE_KEYS, type ModuleRangeKey } from "./analytics";
import { ADMIN_NAV_COUNT_PERMISSIONS, type AdminNavCountKey } from "./admin-nav";
import type { PermissionKey } from "./permissions";

/**
 * The Dashboard module registry (`.specs/admin-dashboard/spec.md` "Modules"): the key, permission, allowed
 * widths, default width, offered ranges and default range of every module. The Zod schemas, the picker and
 * the server all derive from it. Each module slice adds its entry here and, when it belongs to the default
 * layout, sets `inDefaultLayout` (the default order is the order of this list).
 */
export const DASHBOARD_WIDTHS = ["third", "half", "full"] as const;
export type DashboardWidth = (typeof DASHBOARD_WIDTHS)[number];

export interface DashboardModuleDefinition {
  key: string;
  /** The one key that gates the module, or `null` when visibility is decided per row (Needs attention). */
  permission: PermissionKey | null;
  widths: readonly DashboardWidth[];
  defaultWidth: DashboardWidth;
  /** The ranges the module offers (empty for a module with no period figures). */
  ranges: readonly ModuleRangeKey[];
  defaultRange: ModuleRangeKey | null;
  /** Part of the computed default layout. */
  inDefaultLayout: boolean;
}

export const NEEDS_ATTENTION_KEY = "needs-attention";
export const SALES_SUMMARY_KEY = "sales-summary";
export const SALES_TREND_KEY = "sales-trend";
export const ORDER_PIPELINE_KEY = "order-pipeline";
export const PAYMENT_HEALTH_KEY = "payment-health";
export const TOP_PERFUMES_KEY = "top-perfumes";
export const CUSTOMERS_KEY = "customers";
export const NEW_ACCOUNTS_KEY = "new-accounts";
export const CANCELLATIONS_KEY = "cancellations";
export const WALLET_KEY = "wallet";
export const DISCOUNTS_PROMOTIONS_KEY = "discounts-promotions";
export const REVIEWS_KEY = "reviews";

export const DASHBOARD_MODULES = [
  { key: NEEDS_ATTENTION_KEY, permission: null, widths: ["third", "half", "full"], defaultWidth: "full", ranges: [], defaultRange: null, inDefaultLayout: true },
  { key: SALES_SUMMARY_KEY, permission: "view-orders", widths: ["third", "half"], defaultWidth: "third", ranges: MODULE_RANGE_KEYS, defaultRange: "today", inDefaultLayout: true },
  { key: ORDER_PIPELINE_KEY, permission: "view-orders", widths: ["third", "half"], defaultWidth: "third", ranges: MODULE_RANGE_KEYS, defaultRange: "last-30-days", inDefaultLayout: true },
  { key: PAYMENT_HEALTH_KEY, permission: "view-orders", widths: ["third", "half"], defaultWidth: "third", ranges: MODULE_RANGE_KEYS, defaultRange: "last-7-days", inDefaultLayout: true },
  { key: SALES_TREND_KEY, permission: "view-orders", widths: ["half", "full"], defaultWidth: "full", ranges: ["last-7-days", "last-30-days", "this-month", "last-month"], defaultRange: "last-30-days", inDefaultLayout: true },
  { key: TOP_PERFUMES_KEY, permission: "view-orders", widths: ["half", "full"], defaultWidth: "half", ranges: MODULE_RANGE_KEYS, defaultRange: "last-30-days", inDefaultLayout: true },
  { key: CUSTOMERS_KEY, permission: "view-orders", widths: ["third", "half"], defaultWidth: "half", ranges: MODULE_RANGE_KEYS, defaultRange: "last-30-days", inDefaultLayout: true },
  { key: NEW_ACCOUNTS_KEY, permission: "view-users", widths: ["third", "half"], defaultWidth: "third", ranges: MODULE_RANGE_KEYS, defaultRange: "last-30-days", inDefaultLayout: false },
  { key: CANCELLATIONS_KEY, permission: "review-cancellation-requests", widths: ["third", "half"], defaultWidth: "half", ranges: MODULE_RANGE_KEYS, defaultRange: "last-30-days", inDefaultLayout: true },
  { key: WALLET_KEY, permission: "view-wallet-transactions", widths: ["third", "half"], defaultWidth: "third", ranges: MODULE_RANGE_KEYS, defaultRange: "last-30-days", inDefaultLayout: false },
  { key: DISCOUNTS_PROMOTIONS_KEY, permission: "manage-discounts", widths: ["half", "full"], defaultWidth: "half", ranges: MODULE_RANGE_KEYS, defaultRange: "last-30-days", inDefaultLayout: false },
  { key: REVIEWS_KEY, permission: "moderate-reviews", widths: ["third", "half", "full"], defaultWidth: "half", ranges: MODULE_RANGE_KEYS, defaultRange: "last-30-days", inDefaultLayout: true },
] as const satisfies readonly DashboardModuleDefinition[];

export type DashboardModuleKey = (typeof DASHBOARD_MODULES)[number]["key"];
export const DASHBOARD_MODULE_KEYS = DASHBOARD_MODULES.map((module) => module.key) as DashboardModuleKey[];
/** All twelve v1 modules exist; a layout holds each at most once. */
export const DASHBOARD_MODULE_LIMIT = 12;

const BY_KEY: ReadonlyMap<string, DashboardModuleDefinition> = new Map(DASHBOARD_MODULES.map((module) => [module.key, module]));
export const dashboardModule = (key: string): DashboardModuleDefinition | undefined => BY_KEY.get(key);

/**
 * The Needs attention rows, in display order. Each is gated by the view key of the page it links to, which is
 * the same key as that page's menu badge, and counted by the same repository function as the badge.
 */
export const NEEDS_ATTENTION_ROWS = [
  { key: "payments-needing-review", navCountKey: "openReconciliationCases" },
  { key: "refunds-awaiting-completion", navCountKey: "ordersNeedingAction" },
  { key: "paid-orders-awaiting-processing", navCountKey: "ordersNeedingAction" },
  { key: "cancellation-requests", navCountKey: "pendingCancellationRequests" },
  { key: "reviews-awaiting-moderation", navCountKey: "pendingReviews" },
  { key: "contact-messages", navCountKey: "newContactMessages" },
] as const satisfies readonly { key: string; navCountKey: AdminNavCountKey }[];
export type NeedsAttentionRowKey = (typeof NEEDS_ATTENTION_ROWS)[number]["key"];
export const NEEDS_ATTENTION_ROW_KEYS = NEEDS_ATTENTION_ROWS.map((row) => row.key) as NeedsAttentionRowKey[];

export const needsAttentionRowPermission = (row: { navCountKey: AdminNavCountKey }): PermissionKey => ADMIN_NAV_COUNT_PERMISSIONS[row.navCountKey];
