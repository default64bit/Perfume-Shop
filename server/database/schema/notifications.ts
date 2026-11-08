import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  pgTable,
  primaryKey,
  smallint,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, timestamptz, uuidPk } from "./_helpers";
import {
  localeEnum,
  notificationChannelEnum,
  outboxStatusEnum,
  telegramBindingStatusEnum,
} from "./enums";
import { NOTIFICATION_CHANNEL_HEALTH_STATUSES } from "../../../shared/constants/database-enums";
import { permissions, users } from "./identity";

// One logical in-system admin notification per source event. Visible (and sent to Telegram) only to
// admins who currently hold `requiredPermission`. `resolvedAt` is set when the underlying task is
// resolved; marking a notification read never sets it.
export const notifications = pgTable(
  "notifications",
  {
    id: uuidPk(),
    type: text().notNull(),
    requiredPermission: text()
      .notNull()
      .references(() => permissions.key, { onDelete: "restrict" }),
    sourceEntityType: text().notNull(),
    sourceEntityId: text().notNull(),
    // At most three non-personal values (order number, amount, case type, perfume names), stored raw: the
    // inbox and the external channels format them for their reader's locale.
    tokens: text().array(),
    dedupeKey: text().notNull(),
    createdAt: createdAt(),
    resolvedAt: timestamptz(),
  },
  (t) => [
    uniqueIndex("notifications_dedupe_key_unique").on(t.dedupeKey),
    check("notifications_token_limit", sql`${t.tokens} IS NULL OR cardinality(${t.tokens}) <= 3`),
    index("notifications_unresolved_idx")
      .on(t.requiredPermission, t.createdAt.desc())
      .where(sql`${t.resolvedAt} IS NULL`),
  ],
);

// Per-admin read state. A missing row means unread for that admin.
export const adminNotificationReads = pgTable(
  "admin_notification_reads",
  {
    notificationId: uuid()
      .notNull()
      .references(() => notifications.id, { onDelete: "cascade" }),
    adminUserId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    readAt: timestamptz().notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.notificationId, t.adminUserId] })],
);

// Transactional outbox: one row per (event, channel, recipient), created in the same transaction as
// the business change. Templated SMS carries only a semantic event key, locale and at most three
// token values; OTP codes never appear here. After the retention window the worker nulls
// `recipient` and `tokens` and sets `payloadPurgedAt`, keeping the idempotency metadata.
export const notificationOutbox = pgTable(
  "notification_outbox",
  {
    id: uuidPk(),
    dedupeKey: text().notNull(),
    channel: notificationChannelEnum().notNull(),
    eventKey: text().notNull(),
    locale: localeEnum(),
    recipient: text(),
    tokens: text().array(),
    sourceEntityType: text().notNull(),
    sourceEntityId: text().notNull(),
    notificationId: uuid().references(() => notifications.id, { onDelete: "restrict" }),
    status: outboxStatusEnum().notNull().default("queued"),
    attemptCount: smallint().notNull().default(0),
    nextAttemptAt: timestamptz().notNull().defaultNow(),
    leasedUntil: timestamptz(),
    leasedBy: text(),
    // Set only on admin-channel rows (customer SMS rows have none and are never skipped).
    recipientUserId: uuid().references(() => users.id, { onDelete: "restrict" }),
    deliveredAt: timestamptz(),
    terminalFailedAt: timestamptz(),
    skippedAt: timestamptz(),
    lastFailureCategory: text(),
    payloadPurgedAt: timestamptz(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("notification_outbox_dedupe_key_unique").on(t.dedupeKey),
    index("notification_outbox_due_idx")
      .on(t.nextAttemptAt)
      .where(sql`${t.status} IN ('queued', 'claimed')`),
    index("notification_outbox_retention_idx").on(t.status, t.deliveredAt, t.terminalFailedAt, t.skippedAt),
    index("notification_outbox_recipient_user_idx").on(t.recipientUserId),
    check("notification_outbox_attempts_range", sql`${t.attemptCount} BETWEEN 0 AND 5`),
    check(
      "notification_outbox_token_limit",
      sql`${t.tokens} IS NULL OR cardinality(${t.tokens}) <= 3`,
    ),
    check(
      "notification_outbox_status_timestamps",
      // `::text` on the new value: it cannot be compared as an enum in the migration that adds it.
      sql`(${t.status} = 'delivered') = (${t.deliveredAt} IS NOT NULL)
        AND (${t.status} = 'failed') = (${t.terminalFailedAt} IS NOT NULL)
        AND (${t.status}::text = 'skipped') = (${t.skippedAt} IS NOT NULL)`,
    ),
  ],
);

// Opt-in admin Telegram subscription, created only after contact-ownership verification.
// At most one active binding per admin and per Telegram identity. `phoneE164` is the phone verified at
// bind time; a phone change or demotion/disablement invalidates the binding.
export const adminTelegramBindings = pgTable(
  "admin_telegram_bindings",
  {
    id: uuidPk(),
    adminUserId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    telegramUserId: bigint({ mode: "number" }).notNull(),
    chatId: bigint({ mode: "number" }).notNull(),
    phoneE164: text("phone_e164").notNull(),
    status: telegramBindingStatusEnum().notNull().default("active"),
    verifiedAt: timestamptz().notNull().defaultNow(),
    endedAt: timestamptz(),
    endedReason: text(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("admin_telegram_bindings_one_active_per_admin_unique")
      .on(t.adminUserId)
      .where(sql`${t.status} = 'active'`),
    uniqueIndex("admin_telegram_bindings_one_active_per_telegram_unique")
      .on(t.telegramUserId)
      .where(sql`${t.status} = 'active'`),
    check(
      "admin_telegram_bindings_end_matches_status",
      sql`(${t.status} = 'active') = (${t.endedAt} IS NULL)`,
    ),
  ],
);

// An admin's choice per external channel. A missing row means on; the in-app inbox cannot be turned off.
export const adminNotificationChannelPreferences = pgTable(
  "admin_notification_channel_preferences",
  {
    adminUserId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    channel: notificationChannelEnum().notNull(),
    enabled: boolean().notNull(),
    updatedAt: timestamptz().notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.adminUserId, t.channel] })],
);

// An admin's own notification settings that are not per channel: the message language every external
// channel uses. A missing row means the default (fa).
export const adminNotificationSettings = pgTable("admin_notification_settings", {
  adminUserId: uuid()
    .primaryKey()
    .references(() => users.id, { onDelete: "restrict" }),
  messageLocale: localeEnum().notNull().default("fa"),
  updatedAt: timestamptz().notNull().defaultNow(),
});

// Circuit-breaker state of an external admin channel; a missing row means operational.
export const notificationChannelHealth = pgTable(
  "notification_channel_health",
  {
    channel: notificationChannelEnum().primaryKey(),
    status: text().notNull().default("operational"),
    since: timestamptz().notNull().defaultNow(),
    consecutiveFailures: integer().notNull().default(0),
    lastFailureCategory: text(),
    nextProbeAt: timestamptz(),
  },
  (t) => [
    check("notification_channel_health_status", sql`${t.status} IN (${sql.join(NOTIFICATION_CHANNEL_HEALTH_STATUSES.map((status) => sql.raw(`'${status}'`)), sql`, `)})`),
    check("notification_channel_health_failures_nonnegative", sql`${t.consecutiveFailures} >= 0`),
  ],
);

// One browser Web Push subscription per admin push device (.specs/notifications/spec.md "Browser push channel for
// admins"). The endpoint is a capability URL: it is unique here, read only at send time, and never copied into the
// outbox (whose `recipient` is this row's id), logs or audit. `device_label` is derived from the user agent, which is
// not stored. Subscriptions outlive sessions; the retention job purges ones with no success for 90 days.
export const adminPushSubscriptions = pgTable(
  "admin_push_subscriptions",
  {
    id: uuidPk(),
    adminUserId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    endpoint: text().notNull(),
    p256dh: text().notNull(),
    auth: text().notNull(),
    // The locale of the service worker that subscribed (`/admin` = fa, `/en/admin` = en).
    localeScope: localeEnum().notNull(),
    deviceLabel: text().notNull(),
    createdAt: createdAt(),
    lastSuccessAt: timestamptz(),
    lastFailureAt: timestamptz(),
  },
  (t) => [uniqueIndex("admin_push_subscriptions_endpoint_unique").on(t.endpoint), index("admin_push_subscriptions_admin_idx").on(t.adminUserId)],
);
