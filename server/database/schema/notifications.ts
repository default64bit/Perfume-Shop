import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  index,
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
    dedupeKey: text().notNull(),
    createdAt: createdAt(),
    resolvedAt: timestamptz(),
  },
  (t) => [
    uniqueIndex("notifications_dedupe_key_unique").on(t.dedupeKey),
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
    deliveredAt: timestamptz(),
    terminalFailedAt: timestamptz(),
    lastFailureCategory: text(),
    payloadPurgedAt: timestamptz(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("notification_outbox_dedupe_key_unique").on(t.dedupeKey),
    index("notification_outbox_due_idx")
      .on(t.nextAttemptAt)
      .where(sql`${t.status} IN ('queued', 'claimed')`),
    index("notification_outbox_retention_idx").on(t.status, t.deliveredAt, t.terminalFailedAt),
    check("notification_outbox_attempts_range", sql`${t.attemptCount} BETWEEN 0 AND 5`),
    check(
      "notification_outbox_token_limit",
      sql`${t.tokens} IS NULL OR cardinality(${t.tokens}) <= 3`,
    ),
    check(
      "notification_outbox_status_timestamps",
      sql`(${t.status} = 'delivered') = (${t.deliveredAt} IS NOT NULL)
        AND (${t.status} = 'failed') = (${t.terminalFailedAt} IS NOT NULL)`,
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
