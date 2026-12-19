import type { PermissionKey } from "./permissions";

export const ADMIN_NAV_GROUPS = ["dashboard", "catalog", "sales", "merchandising", "people", "system"] as const;
export type AdminNavGroup = (typeof ADMIN_NAV_GROUPS)[number];

/** The queue counts a nav item may show (admin-shell spec "Nav items may show a queue count"). */
export const ADMIN_NAV_COUNT_KEYS = ["pendingReviews", "ordersNeedingAction", "pendingCancellationRequests", "openReconciliationCases", "newContactMessages"] as const;
export type AdminNavCountKey = (typeof ADMIN_NAV_COUNT_KEYS)[number];

/** The permission that owns each count; the endpoint computes a count only for an actor who holds it. */
export const ADMIN_NAV_COUNT_PERMISSIONS: Record<AdminNavCountKey, PermissionKey> = {
  pendingReviews: "moderate-reviews",
  ordersNeedingAction: "view-orders",
  pendingCancellationRequests: "review-cancellation-requests",
  openReconciliationCases: "view-payment-reconciliation",
  newContactMessages: "manage-shop-content",
};

export interface AdminNavItem {
  key: string;
  group: AdminNavGroup;
  order: number;
  labelKey: string;
  /** Page route name by the Nuxt convention: `admin-<segments>` for `/admin/<segments>`. */
  routeName: string;
  /** Locale-neutral path, used for the active item and the breadcrumb. */
  path: string;
  /** The one existing key that lets an admin enter the page; null only for the Dashboard. */
  permission: PermissionKey | null;
  /** The queue count shown as a badge on the item, when any. */
  countKey?: AdminNavCountKey;
}

const item = (
  key: string,
  group: AdminNavGroup,
  order: number,
  permission: PermissionKey | null,
  segment = key,
  countKey?: AdminNavCountKey,
): AdminNavItem => ({
  key,
  group,
  order,
  labelKey: `admin.nav.items.${key.replace(/-(\w)/g, (_, c: string) => c.toUpperCase())}`,
  routeName: segment ? `admin-${segment}` : "admin",
  path: segment ? `/admin/${segment}` : "/admin",
  permission,
  ...(countKey ? { countKey } : {}),
});

/**
 * Every v1 admin destination, pre-declared (admin-shell spec). A feature registers by creating its
 * page at the declared route name; the menu shows an item only when the page exists and the admin
 * holds its permission.
 */
export const ADMIN_NAV: readonly AdminNavItem[] = [
  item("dashboard", "dashboard", 0, null, ""),
  item("reports", "dashboard", 1, "view-analytics"),
  item("products", "catalog", 0, "view-products"),
  item("brands", "catalog", 1, "manage-brands"),
  item("scent-notes", "catalog", 2, "manage-scent-notes"),
  item("occasions", "catalog", 3, "manage-occasions"),
  item("bottle-sizes", "catalog", 4, "manage-bottle-sizes"),
  item("import", "catalog", 5, "import-catalog"),
  item("orders", "sales", 0, "view-orders", "orders", "ordersNeedingAction"),
  item("cancellation-requests", "sales", 1, "review-cancellation-requests", "cancellation-requests", "pendingCancellationRequests"),
  item("payment-reconciliation", "sales", 2, "view-payment-reconciliation", "payment-reconciliation", "openReconciliationCases"),
  item("wallets", "sales", 3, "view-wallets"),
  item("discounts", "merchandising", 0, "manage-discounts"),
  item("reviews", "merchandising", 1, "moderate-reviews", "reviews", "pendingReviews"),
  item("shop-content", "merchandising", 2, "manage-shop-content", "shop-content", "newContactMessages"),
  item("blog", "merchandising", 3, "manage-blog"),
  item("users", "people", 0, "view-users"),
  item("roles", "people", 1, "view-roles"),
  item("shop-settings", "system", 0, "view-shop-settings"),
  item("audit-log", "system", 1, "view-audit-log"),
];
