import type { PermissionKey } from "./permissions";

// The presentation and dependency data of the permission catalog (admin-roles spec "Permission
// editor", "Permission prerequisite map", "Permission labels"): which of the 8 groups each key belongs
// to, and which keys it needs. Used by the role editor and by the server, so both enforce one map.
// Labels and hints live in i18n under `admin.permissions.*` (drafted from the prototype, unapproved).

export const PERMISSION_GROUP_IDS = ["users", "roles", "products", "taxonomy", "orders", "money", "merch", "settings"] as const;
export type PermissionGroupId = (typeof PERMISSION_GROUP_IDS)[number];

/** The groups in editor order, each with its keys in display order. */
export const PERMISSION_GROUPS: readonly { id: PermissionGroupId; keys: readonly PermissionKey[] }[] = [
  { id: "users", keys: ["view-users", "create-users", "edit-users", "disable-users", "promote-admins", "demote-admins"] },
  { id: "roles", keys: ["view-roles", "manage-roles"] },
  {
    id: "products",
    keys: ["view-products", "create-products", "edit-products", "publish-products", "archive-products", "manage-product-availability", "manage-product-prices", "manage-product-images", "import-catalog"],
  },
  { id: "taxonomy", keys: ["manage-bottle-sizes", "manage-brands", "manage-scent-notes", "manage-occasions"] },
  { id: "orders", keys: ["view-orders", "manage-order-fulfillment", "review-cancellation-requests", "view-analytics"] },
  {
    id: "money",
    keys: ["issue-refunds", "view-refund-destinations", "view-wallets", "view-wallet-transactions", "adjust-wallets", "view-payment-reconciliation", "resolve-payment-reconciliation"],
  },
  { id: "merch", keys: ["manage-discounts", "moderate-reviews", "manage-shop-content", "manage-blog"] },
  { id: "settings", keys: ["view-shop-settings", "manage-delivery-settings", "manage-gift-wrap-settings", "view-audit-log"] },
];

/** The group a key belongs to. */
export const PERMISSION_GROUP_OF: Readonly<Record<PermissionKey, PermissionGroupId>> = Object.fromEntries(
  PERMISSION_GROUPS.flatMap((group) => group.keys.map((key) => [key, group.id])),
) as Record<PermissionKey, PermissionGroupId>;

/**
 * Direct prerequisites: a role holding a key must hold everything listed for it. Every catalog key has
 * an entry (an empty list is a decision, not an omission). Almost every rule stays inside its group; the
 * two exceptions are the refund permissions of "Payments and wallets", which need "View orders".
 */
export const PERMISSION_PREREQUISITES: Readonly<Record<PermissionKey, readonly PermissionKey[]>> = {
  "view-users": [],
  "create-users": ["view-users"],
  "edit-users": ["view-users"],
  "disable-users": ["view-users"],
  "promote-admins": ["view-users"],
  "demote-admins": ["view-users"],
  "view-roles": [],
  "manage-roles": ["view-roles"],
  "view-products": [],
  "create-products": ["view-products"],
  "edit-products": ["view-products"],
  "publish-products": ["view-products"],
  "archive-products": ["view-products"],
  "manage-product-availability": ["view-products"],
  "manage-product-prices": ["edit-products"],
  "manage-product-images": ["edit-products"],
  "import-catalog": ["view-products"],
  "manage-bottle-sizes": [],
  "manage-brands": [],
  "manage-scent-notes": [],
  "manage-occasions": [],
  "view-orders": [],
  "manage-order-fulfillment": ["view-orders"],
  "review-cancellation-requests": ["view-orders"],
  "view-analytics": [],
  "issue-refunds": ["view-orders"],
  "view-refund-destinations": ["view-orders"],
  "view-wallets": [],
  "view-wallet-transactions": ["view-wallets"],
  "adjust-wallets": ["view-wallets"],
  "view-payment-reconciliation": [],
  "resolve-payment-reconciliation": ["view-payment-reconciliation"],
  "manage-discounts": [],
  "moderate-reviews": [],
  "manage-shop-content": [],
  "manage-blog": [],
  "view-shop-settings": [],
  "manage-delivery-settings": ["view-shop-settings"],
  "manage-gift-wrap-settings": ["view-shop-settings"],
  "view-audit-log": [],
};

const camel = (value: string) => value.replace(/-(\w)/g, (_, char: string) => char.toUpperCase());

/** The i18n key of a permission's label (`admin.permissions.keys.viewUsers.label`). */
export const permissionLabelKey = (key: PermissionKey) => `admin.permissions.keys.${camel(key)}.label`;
/** The i18n key of a permission's one-line hint. */
export const permissionHintKey = (key: PermissionKey) => `admin.permissions.keys.${camel(key)}.hint`;
/** The i18n key of a group's label. */
export const permissionGroupLabelKey = (id: PermissionGroupId) => `admin.permissions.groups.${id}.label`;
/** The i18n key of a group's one-line hint. */
export const permissionGroupHintKey = (id: PermissionGroupId) => `admin.permissions.groups.${id}.hint`;

