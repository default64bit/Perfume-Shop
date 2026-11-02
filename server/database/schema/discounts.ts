import { sql } from "drizzle-orm";
import { boolean, check, index, integer, pgTable, smallint, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { createdAt, timestamptz, toman, updatedAt, uuidPk } from "./_helpers";
import { discountReservationStatusEnum } from "./enums";
import { users } from "./identity";
import { orders } from "./orders";

// Percentage-only codes. `usedCount` counts reserved + consumed reservations; the CHECK makes the
// global cap a database guarantee as long as increments are atomic (UPDATE ... SET used_count =
// used_count + 1). The business window is interpreted in Asia/Tehran by the application.
export const discountCodes = pgTable(
  "discount_codes",
  {
    id: uuidPk(),
    code: text().notNull(),
    percentage: smallint().notNull(),
    startsAt: timestamptz().notNull(),
    endsAt: timestamptz().notNull(),
    enabled: boolean().notNull().default(true),
    minSubtotalToman: toman(),
    maxRedemptions: integer(),
    usedCount: integer().notNull().default(0),
    createdBy: uuid().references(() => users.id, { onDelete: "restrict" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // Codes are stored trimmed; matching is case-insensitive.
    uniqueIndex("discount_codes_code_lower_unique").on(sql`lower(${t.code})`),
    check("discount_codes_code_trimmed", sql`${t.code} = btrim(${t.code}) AND ${t.code} <> ''`),
    check("discount_codes_percentage_range", sql`${t.percentage} BETWEEN 1 AND 99`),
    check("discount_codes_window_order", sql`${t.startsAt} < ${t.endsAt}`),
    check("discount_codes_min_subtotal_positive", sql`${t.minSubtotalToman} IS NULL OR ${t.minSubtotalToman} > 0`),
    check("discount_codes_max_positive", sql`${t.maxRedemptions} IS NULL OR ${t.maxRedemptions} > 0`),
    check(
      "discount_codes_used_within_cap",
      sql`${t.usedCount} >= 0 AND (${t.maxRedemptions} IS NULL OR ${t.usedCount} <= ${t.maxRedemptions})`,
    ),
  ],
);

// reserved -> consumed on payment, reserved -> released on cancel/expiry. Consumed rows are
// permanent, even after a later refund. A released row frees both the user's one-use slot and the
// global capacity.
export const discountReservations = pgTable(
  "discount_reservations",
  {
    id: uuidPk(),
    discountCodeId: uuid()
      .notNull()
      .references(() => discountCodes.id, { onDelete: "restrict" }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    orderId: uuid()
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    status: discountReservationStatusEnum().notNull().default("reserved"),
    createdAt: createdAt(),
    resolvedAt: timestamptz(),
  },
  (t) => [
    uniqueIndex("discount_reservations_order_unique").on(t.orderId),
    // Usage counts per code and status for the admin Discounts list.
    index("discount_reservations_code_status_idx").on(t.discountCodeId, t.status),
    uniqueIndex("discount_reservations_one_use_per_user_unique")
      .on(t.discountCodeId, t.userId)
      .where(sql`${t.status} IN ('reserved', 'consumed')`),
    check(
      "discount_reservations_resolved_matches_status",
      sql`(${t.status} = 'reserved') = (${t.resolvedAt} IS NULL)`,
    ),
  ],
);
