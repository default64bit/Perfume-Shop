// Single source of truth for closed value sets that are persisted as PostgreSQL enums.
// The Drizzle schema (server/database/schema) builds `pgEnum`s from these tuples and
// zod schemas should reuse them, so the database and the API contracts cannot drift.
// Adding a value requires a reviewed migration (`ALTER TYPE ... ADD VALUE`). For POLICY_PAGE_KEYS the
// same migration must also insert the matching `policy_pages` row (guarded by the schema tests).

export const LOCALES = ["fa", "en"] as const;
export type Locale = (typeof LOCALES)[number];

// Identity
export const USER_STATUSES = ["active", "disabled"] as const;
export const OTP_PURPOSES = ["login", "phone_change"] as const;

// Catalog
export const PERFUME_STATUSES = ["draft", "published", "archived"] as const;
export const PERFUME_AVAILABILITIES = ["available", "unavailable"] as const;
export const PERFUME_GENDERS = ["women", "men", "both"] as const;
export const PERFUME_TEMPERATURES = ["cold", "warm"] as const;
export const MEDIA_BUCKETS = ["private", "public"] as const;
export const MEDIA_PURPOSES = ["brand", "scent-note", "product", "about", "promotion", "blog"] as const;
export type MediaPurpose = (typeof MEDIA_PURPOSES)[number];
export const PROMOTION_TARGET_KINDS = ["all", "perfume", "brand", "note", "occasion", "gender", "temperature"] as const;

// Engagement
export const REVIEW_STATUSES = ["pending", "verified", "rejected", "hidden"] as const;
export const CATALOG_EVENT_KINDS = ["detail_view", "search_appearance"] as const;

// Orders
export const ORDER_STATES = [
  "pending_payment",
  "paid",
  "processing",
  "shipped",
  "delivered",
  "expired",
  "cancelled",
  "refunded",
] as const;
export type OrderState = (typeof ORDER_STATES)[number];
export const ACTOR_TYPES = ["user", "admin", "system"] as const;
export const CANCELLATION_REQUEST_STATUSES = ["pending", "approved", "rejected"] as const;

// Payments
export const PAYMENT_INTENT_KINDS = ["order", "wallet_topup"] as const;
export const PAYMENT_INTENT_STATUSES = ["open", "settled", "expired", "cancelled"] as const;
export const PAYMENT_ATTEMPT_STATUSES = [
  "created",
  "redirected",
  "superseded",
  "succeeded",
  "failed",
  "cancelled",
  "expired",
  "pending",
  "unknown",
  "unsupported",
] as const;
export const RECONCILIATION_REASONS = [
  "unknown",
  "late_success",
  "superseded_success",
  "duplicate_success",
  "amount_mismatch",
  "no_callback",
] as const;
export const RECONCILIATION_STATUSES = ["open", "resolved"] as const;
export const RECONCILIATION_RESOLUTIONS = [
  "wallet_credit",
  "manual_return",
  "no_funds_received",
] as const;
export const REFUND_METHODS = ["wallet", "bank_transfer"] as const;
export const REFUND_DESTINATION_KINDS = ["card", "iban"] as const;

// Wallet and discounts
export const WALLET_LEDGER_ENTRY_TYPES = [
  "topup_credit",
  "late_topup_credit",
  "order_debit",
  "refund_credit",
  "adjustment",
] as const;
export const WALLET_HOLD_STATUSES = ["active", "consumed", "released"] as const;
export const DISCOUNT_RESERVATION_STATUSES = ["reserved", "consumed", "released"] as const;

// Content
export const POLICY_PAGE_KEYS = [
  "terms",
  "privacy",
  "delivery_and_tracking",
  "cancellation_and_refunds",
] as const;
export const CONTACT_LINK_GROUPS = ["messaging", "social"] as const;
export const CONTACT_MESSAGE_STATUSES = ["new", "handled"] as const;
export type ContactMessageStatus = (typeof CONTACT_MESSAGE_STATUSES)[number];
export const BLOG_LOCALE_STATUSES = ["draft", "published"] as const;
export type BlogLocaleStatus = (typeof BLOG_LOCALE_STATUSES)[number];

// Notifications and audit
export const NOTIFICATION_CHANNELS = ["sms", "telegram", "push"] as const;
// `skipped`: an admin-channel row closed at send time because the channel, the preference, the recipient or
// the item no longer allows it (never a customer SMS).
export const OUTBOX_STATUSES = ["queued", "claimed", "delivered", "failed", "skipped"] as const;
export const NOTIFICATION_CHANNEL_HEALTH_STATUSES = ["operational", "degraded"] as const;
export const TELEGRAM_BINDING_STATUSES = ["active", "stopped", "invalidated"] as const;
export const AUDIT_OUTCOMES = ["success", "denied", "failed"] as const;
