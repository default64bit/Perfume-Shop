// Canonical v1 admin permission catalog (.specs/admin-accounts/spec.md). Permission definitions are code-defined and
// seeded; they are never created or edited in the admin UI. Adding a key here is picked up by the next seed run,
// which also grants it to the `super` role. There is deliberately no `delete-users` permission in v1.
export const PERMISSION_KEYS = [
  // Users/accounts
  "view-users",
  "create-users",
  "edit-users",
  "disable-users",
  "promote-admins",
  "demote-admins",
  // Roles
  "view-roles",
  "manage-roles",
  // Products
  "view-products",
  "create-products",
  "edit-products",
  "publish-products",
  "archive-products",
  "manage-product-availability",
  "manage-product-prices",
  "manage-product-images",
  "import-catalog",
  // Catalog taxonomy
  "manage-bottle-sizes",
  "manage-brands",
  "manage-scent-notes",
  "manage-occasions",
  // Orders/fulfillment
  "view-orders",
  "manage-order-fulfillment",
  "review-cancellation-requests",
  "view-analytics",
  // Payments/wallet
  "issue-refunds",
  "view-refund-destinations",
  "view-wallets",
  "view-wallet-transactions",
  "adjust-wallets",
  "view-payment-reconciliation",
  "resolve-payment-reconciliation",
  // Merchandising/content
  "manage-discounts",
  "moderate-reviews",
  "manage-shop-content",
  "manage-blog",
  // Settings/audit
  "view-shop-settings",
  "manage-delivery-settings",
  "manage-gift-wrap-settings",
  "view-audit-log",
] as const;

export type PermissionKey = (typeof PERMISSION_KEYS)[number];
export const SUPER_ROLE_NAME = "super";
