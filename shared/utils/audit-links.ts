import type { PermissionKey } from "../constants/permissions";

// Open links of the Details panel (admin-audit-log spec "Details panel"): an event links to its record's own admin page
// only when the entity has one, the viewer holds that page's permission, and, for users, roles, orders and perfumes, the
// record still exists. Everything else (brands, scent notes, occasions, discounts, Telegram, every `*.delete`, unknown
// keys) has no link.
export type AuditLookupType = "user" | "role" | "order" | "perfume";
export type AuditLinkKind = "product" | "order" | "wallet" | "user" | "role" | "case" | "review" | "settings" | "prices" | "article";

export interface AuditOpenLink {
  kind: AuditLinkKind;
  /** The path without the locale prefix; the client adds `/en`. */
  path: string;
  /** The nav permission of the page it opens. */
  permission: PermissionKey;
  /** The record that must still exist for the link to show; null when the page needs no lookup. */
  lookup: { type: AuditLookupType; id: string } | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuid = (value: unknown): string | null => (typeof value === "string" && UUID.test(value) ? value : null);
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** The link of an event, or null. `summary` is read only for the order or user id some actions name. */
export function auditOpenLinkOf(action: string, entityType: string, entityId: string | null, summary: unknown): AuditOpenLink | null {
  if (action.endsWith(".delete")) return null;
  const s = isRecord(summary) ? summary : {};
  const id = uuid(entityId);
  const group = action.split(".")[0] ?? "";
  const order = (orderId: string | null): AuditOpenLink | null => (orderId ? { kind: "order", path: `/admin/orders/${orderId}`, permission: "view-orders", lookup: { type: "order", id: orderId } } : null);
  switch (group) {
    case "product":
      return id ? { kind: "product", path: `/admin/products/${id}`, permission: "view-products", lookup: { type: "perfume", id } } : null;
    case "order":
    case "refund":
      return entityType === "order" ? order(id) : null;
    case "cancellation_request":
      return order(uuid(s.orderId));
    case "refund_destination":
      return order(uuid(s.orderId) ?? (entityType === "order" ? id : null));
    case "reconciliation":
      return id ? { kind: "case", path: `/admin/payment-reconciliation?case=${id}`, permission: "view-payment-reconciliation", lookup: null } : null;
    case "wallet": {
      const userId = uuid(s.userId);
      return userId ? { kind: "wallet", path: `/admin/wallets/${userId}`, permission: "view-wallets", lookup: { type: "user", id: userId } } : null;
    }
    case "user":
      return id ? { kind: "user", path: `/admin/users/${id}`, permission: "view-users", lookup: { type: "user", id } } : null;
    case "role":
      return id && (action === "role.create" || action === "role.update") ? { kind: "role", path: `/admin/roles/${id}`, permission: "view-roles", lookup: { type: "role", id } } : null;
    case "review":
      return id ? { kind: "review", path: `/admin/reviews?review=${id}`, permission: "moderate-reviews", lookup: null } : null;
    case "shop_settings":
      return { kind: "settings", path: "/admin/shop-settings", permission: "view-shop-settings", lookup: null };
    case "bottle-size":
      return action === "bottle-size.prices" && id ? { kind: "prices", path: `/admin/bottle-sizes/${id}/prices`, permission: "manage-bottle-sizes", lookup: null } : null;
    case "blog_article":
      return id ? { kind: "article", path: `/admin/blog/${id}`, permission: "manage-blog", lookup: null } : null;
    default:
      return null;
  }
}
