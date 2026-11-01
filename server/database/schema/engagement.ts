import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  pgTable,
  primaryKey,
  smallint,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, provinceKeyCondition, timestamptz, updatedAt, uuidPk } from "./_helpers";
import { catalogEventKindEnum, reviewStatusEnum } from "./enums";
import { perfumes } from "./catalog";
import { users } from "./identity";

// Account-owned favorite; one per user and perfume. Rows are kept when a perfume is archived or
// the account is disabled; ranking queries filter on those states.
export const favorites = pgTable(
  "favorites",
  {
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    perfumeId: uuid()
      .notNull()
      .references(() => perfumes.id, { onDelete: "restrict" }),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.perfumeId] }),
    index("favorites_user_recent_idx").on(t.userId, t.createdAt.desc()),
    index("favorites_perfume_idx").on(t.perfumeId, t.createdAt.desc()),
  ],
);

// History-preserving: rejected and hidden rows stay and do not block resubmission.
// The Buyer badge is derived from orders at read time and is never stored here.
export const reviews = pgTable(
  "reviews",
  {
    id: uuidPk(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    perfumeId: uuid()
      .notNull()
      .references(() => perfumes.id, { onDelete: "restrict" }),
    ranking: smallint().notNull(),
    body: text().notNull(),
    status: reviewStatusEnum().notNull().default("pending"),
    moderationReason: text(),
    moderatedBy: uuid().references(() => users.id, { onDelete: "restrict" }),
    verifiedAt: timestamptz(),
    moderatedAt: timestamptz(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("reviews_one_active_per_user_perfume_unique")
      .on(t.userId, t.perfumeId)
      .where(sql`${t.status} IN ('pending', 'verified')`),
    index("reviews_public_list_idx")
      .on(t.perfumeId, t.verifiedAt.desc(), t.createdAt.desc(), t.id)
      .where(sql`${t.status} = 'verified'`),
    index("reviews_moderation_queue_idx")
      .on(t.createdAt)
      .where(sql`${t.status} = 'pending'`),
    index("reviews_verified_admin_idx")
      .on(t.verifiedAt.desc(), t.id.desc())
      .where(sql`${t.status} = 'verified'`),
    index("reviews_moderated_admin_idx")
      .on(t.status, t.moderatedAt.desc(), t.id.desc())
      .where(sql`${t.status} IN ('rejected', 'hidden')`),
    check("reviews_ranking_range", sql`${t.ranking} BETWEEN 1 AND 5`),
    check("reviews_body_length", sql`btrim(${t.body}) <> '' AND char_length(${t.body}) <= 1000`),
    check(
      "reviews_reason_required",
      sql`${t.status} NOT IN ('rejected', 'hidden') OR btrim(coalesce(${t.moderationReason}, '')) <> ''`,
    ),
    check("reviews_verified_has_timestamp", sql`${t.status} <> 'verified' OR ${t.verifiedAt} IS NOT NULL`),
  ],
);

// Anonymous first-party events behind the Popular ranking: random visitor id, no account identity,
// no fingerprint, no IP. Detail rows are kept 35 days; the score window is 30 days.
export const catalogEvents = pgTable(
  "catalog_events",
  {
    id: uuidPk(),
    kind: catalogEventKindEnum().notNull(),
    perfumeId: uuid()
      .notNull()
      .references(() => perfumes.id, { onDelete: "restrict" }),
    visitorId: uuid().notNull(),
    normalizedQuery: text(),
    // Calendar day in Asia/Tehran, computed by the application.
    eventDay: date({ mode: "string" }).notNull(),
    occurredAt: timestamptz().notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("catalog_events_detail_view_daily_unique")
      .on(t.visitorId, t.perfumeId, t.eventDay)
      .where(sql`${t.kind} = 'detail_view'`),
    uniqueIndex("catalog_events_search_daily_unique")
      .on(t.visitorId, t.perfumeId, t.normalizedQuery, t.eventDay)
      .where(sql`${t.kind} = 'search_appearance'`),
    index("catalog_events_perfume_time_idx").on(t.perfumeId, t.occurredAt),
    index("catalog_events_time_idx").on(t.occurredAt),
    check(
      "catalog_events_query_matches_kind",
      sql`(${t.kind} = 'search_appearance') = (${t.normalizedQuery} IS NOT NULL)`,
    ),
  ],
);

// Saved delivery places (profile). An order stores its own immutable snapshot of the chosen one.
export const addresses = pgTable(
  "addresses",
  {
    id: uuidPk(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    label: text(),
    province: text().notNull(),
    city: text().notNull(),
    postalCode: text().notNull(),
    addressText: text().notNull(),
    recipientPhone: text().notNull(),
    isDefault: boolean().notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("addresses_user_idx").on(t.userId),
    uniqueIndex("addresses_one_default_per_user_unique")
      .on(t.userId)
      .where(sql`${t.isDefault}`),
    check("addresses_province_key", provinceKeyCondition(t.province)),
    check("addresses_postal_code_format", sql`${t.postalCode} ~ '^[0-9]{10}$'`),
    // The recipient phone is an Iranian mobile in its canonical form; landlines are not accepted in v1.
    check("addresses_recipient_phone_format", sql`${t.recipientPhone} ~ '^\\+989[0-9]{9}$'`),
    check(
      "addresses_required_text",
      sql`btrim(${t.province}) <> '' AND btrim(${t.city}) <> '' AND btrim(${t.addressText}) <> '' AND btrim(${t.recipientPhone}) <> ''`,
    ),
  ],
);
