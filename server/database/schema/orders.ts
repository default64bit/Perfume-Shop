import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  pgTable,
  smallint,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, provinceKeyCondition, timestamptz, toman, updatedAt, uuidPk } from "./_helpers";
import {
  actorTypeEnum,
  cancellationRequestStatusEnum,
  localeEnum,
  orderStateEnum,
} from "./enums";
import { bottleSizes, mediaObjects, perfumes } from "./catalog";
import { users } from "./identity";
import { promotions } from "./promotions";

// Single-use, five-minute confirmation token. Only the token's hash is stored; `fingerprint` is a
// hash of every bound input (cart lines, prices, address/contact, locale, discount result, ...).
export const checkoutQuotes = pgTable(
  "checkout_quotes",
  {
    id: uuidPk(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    tokenHash: text().notNull(),
    fingerprint: text().notNull(),
    totalToman: toman().notNull(),
    settingsRevision: integer().notNull(),
    locale: localeEnum().notNull(),
    expiresAt: timestamptz().notNull(),
    // Set in the same transaction that creates the order; unique => a token creates at most one order.
    orderId: uuid().references((): import("drizzle-orm/pg-core").AnyPgColumn => orders.id, {
      onDelete: "restrict",
    }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("checkout_quotes_token_hash_unique").on(t.tokenHash),
    uniqueIndex("checkout_quotes_order_unique").on(t.orderId),
    index("checkout_quotes_user_idx").on(t.userId),
    index("checkout_quotes_expiry_idx").on(t.expiresAt),
    check("checkout_quotes_total_positive", sql`${t.totalToman} > 0`),
  ],
);

// The commercial and delivery snapshot is immutable after creation. Payment deadline and redirect
// count live on `payment_intents`, not here. Pre-shipment destination corrections are separate rows
// in `order_delivery_corrections`; the active destination is derived from them.
export const orders = pgTable(
  "orders",
  {
    id: uuidPk(),
    orderNumber: bigint({ mode: "number" }).notNull().generatedAlwaysAsIdentity({ startWith: 100001 }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    state: orderStateEnum().notNull().default("pending_payment"),
    checkoutLocale: localeEnum().notNull(),

    // Purchaser snapshot (order SMS always goes to the verified phone captured here).
    purchaserGivenName: text().notNull(),
    purchaserFamilyName: text().notNull(),
    purchaserPhoneSnapshot: text().notNull(),
    extraPhone: text(),

    // Delivery snapshot.
    deliveryProvince: text().notNull(),
    deliveryCity: text().notNull(),
    deliveryPostalCode: text().notNull(),
    deliveryAddressText: text().notNull(),
    recipientPhone: text().notNull(),
    // Recipient name snapshot. Nullable because orders created before the Recipient card have none.
    recipientGivenName: text(),
    recipientFamilyName: text(),

    // Money snapshot (integer Toman). The merchandise subtotal is after Promotions; the list subtotal is
    // before them, so their difference is the promotion savings.
    merchandiseSubtotalToman: toman().notNull(),
    listSubtotalToman: toman().notNull(),
    promotionSavingsToman: toman().notNull().default(0),
    discountCode: text(),
    discountPercentage: smallint(),
    discountQualifyingSubtotalToman: toman(),
    discountToman: toman().notNull().default(0),
    deliveryBaseFeeToman: toman().notNull(),
    freeDeliveryThresholdToman: toman().notNull(),
    qualifyingSubtotalToman: toman().notNull(),
    freeDeliveryApplied: boolean().notNull(),
    deliveryChargeToman: toman().notNull(),
    giftWrapSelected: boolean().notNull().default(false),
    giftWrapFeeToman: toman().notNull().default(0),
    payableTotalToman: toman().notNull(),

    // Set exactly when payment is verified; distinguishes "cancelled after paying" from
    // "cancelled before paying" and drives Best seller and the Buyer badge.
    paidAt: timestamptz(),
    trackingCode: text(),

    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("orders_order_number_unique").on(t.orderNumber),
    index("orders_user_recent_idx").on(t.userId, t.createdAt.desc()),
    index("orders_state_recent_idx").on(t.state, t.createdAt),
    index("orders_paid_at_idx").on(t.paidAt).where(sql`${t.paidAt} IS NOT NULL`),
    // Analytics (#380): the trailing columns let the Sales, Orders, Products and Discounts reports answer from the index alone.
    index("orders_paid_report_idx")
      .on(t.paidAt, t.id, t.payableTotalToman, t.userId, t.deliveryProvince, t.discountToman, t.merchandiseSubtotalToman, t.discountCode)
      .where(sql`${t.paidAt} IS NOT NULL`),
    index("orders_created_report_idx").on(t.createdAt, t.state, t.paidAt),
    // Buyers and first-ever paid orders (Customers report and Customers module) scan this in `user_id` order.
    index("orders_user_paid_idx").on(t.userId, t.paidAt).where(sql`${t.paidAt} IS NOT NULL`),
    // Open-order limit (`user_id, state`); the hourly limit is served by `orders_user_recent_idx`.
    index("orders_user_state_idx").on(t.userId, t.state),
    // Keyset pagination of the admin list.
    index("orders_created_idx").on(t.createdAt, t.id),
    index("orders_purchaser_phone_idx").on(t.purchaserPhoneSnapshot),
    index("orders_recipient_phone_idx").on(t.recipientPhone),
    // The admin "Needs action" queue (paid orders, oldest first).
    index("orders_paid_queue_idx")
      .on(t.createdAt, t.id)
      .where(sql`${t.state} = 'paid'`),
    check("orders_delivery_province_key", provinceKeyCondition(t.deliveryProvince)),
    check("orders_delivery_postal_code_format", sql`${t.deliveryPostalCode} ~ '^[0-9]{10}$'`),
    check("orders_amounts_nonnegative", sql`${t.merchandiseSubtotalToman} > 0 AND ${t.discountToman} >= 0 AND ${t.deliveryChargeToman} >= 0 AND ${t.giftWrapFeeToman} >= 0`),
    check(
      "orders_payable_total_consistent",
      sql`${t.payableTotalToman} = ${t.merchandiseSubtotalToman} - ${t.discountToman} + ${t.deliveryChargeToman} + ${t.giftWrapFeeToman}`,
    ),
    check("orders_discount_not_above_subtotal", sql`${t.discountToman} < ${t.merchandiseSubtotalToman}`),
    check(
      "orders_discount_snapshot_complete",
      sql`(${t.discountCode} IS NULL AND ${t.discountPercentage} IS NULL AND ${t.discountQualifyingSubtotalToman} IS NULL AND ${t.discountToman} = 0)
        OR (${t.discountCode} IS NOT NULL AND ${t.discountPercentage} BETWEEN 1 AND 99 AND ${t.discountQualifyingSubtotalToman} IS NOT NULL)`,
    ),
    check("orders_promotion_savings_consistent", sql`${t.promotionSavingsToman} >= 0 AND ${t.listSubtotalToman} - ${t.merchandiseSubtotalToman} = ${t.promotionSavingsToman}`),
    check("orders_gift_wrap_fee_matches_choice", sql`${t.giftWrapSelected} OR ${t.giftWrapFeeToman} = 0`),
    check("orders_free_delivery_consistent", sql`NOT ${t.freeDeliveryApplied} OR ${t.deliveryChargeToman} = 0`),
    check(
      "orders_paid_at_matches_state",
      sql`${t.state} NOT IN ('paid', 'processing', 'shipped', 'delivered', 'refunded') OR ${t.paidAt} IS NOT NULL`,
    ),
    check(
      "orders_unpaid_terminal_states_have_no_paid_at",
      sql`${t.state} NOT IN ('pending_payment', 'expired') OR ${t.paidAt} IS NULL`,
    ),
  ],
);

export const orderItems = pgTable(
  "order_items",
  {
    id: uuidPk(),
    orderId: uuid()
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    perfumeId: uuid()
      .notNull()
      .references(() => perfumes.id, { onDelete: "restrict" }),
    bottleSizeId: uuid()
      .notNull()
      .references(() => bottleSizes.id, { onDelete: "restrict" }),
    perfumeSlug: text().notNull(),
    perfumeNameFa: text().notNull(),
    perfumeNameEn: text().notNull(),
    sizeMl: integer().notNull(),
    // The price paid. With a Promotion the list price minus it is the rounded saving; without one they are equal.
    unitPriceToman: toman().notNull(),
    listUnitPriceToman: toman().notNull(),
    // The Promotion that applied when the order was placed, kept as it was then. RESTRICT: one an order used cannot be deleted.
    promotionId: uuid().references(() => promotions.id, { onDelete: "restrict" }),
    promotionTitleFa: text(),
    promotionTitleEn: text(),
    promotionPercentage: smallint(),
    quantity: smallint().notNull(),
    lineSubtotalToman: toman().notNull(),
    // RESTRICT: a media object shown by any historical order line can never be removed.
    imageMediaObjectId: uuid()
      .notNull()
      .references(() => mediaObjects.id, { onDelete: "restrict" }),
    imageObjectKey: text().notNull(),
  },
  (t) => [
    uniqueIndex("order_items_line_unique").on(t.orderId, t.perfumeId, t.bottleSizeId),
    index("order_items_perfume_idx").on(t.perfumeId),
    index("order_items_bottle_size_idx").on(t.bottleSizeId),
    index("order_items_media_idx").on(t.imageMediaObjectId),
    index("order_items_promotion_idx").on(t.promotionId).where(sql`${t.promotionId} IS NOT NULL`),
    check("order_items_quantity_range", sql`${t.quantity} BETWEEN 1 AND 5`),
    check("order_items_unit_price_positive", sql`${t.unitPriceToman} > 0`),
    check("order_items_subtotal_consistent", sql`${t.lineSubtotalToman} = ${t.unitPriceToman} * ${t.quantity}`),
    check(
      "order_items_promotion_snapshot",
      sql`(${t.promotionId} IS NULL AND ${t.promotionTitleFa} IS NULL AND ${t.promotionTitleEn} IS NULL AND ${t.promotionPercentage} IS NULL AND ${t.listUnitPriceToman} = ${t.unitPriceToman})
        OR (${t.promotionId} IS NOT NULL AND ${t.promotionTitleFa} IS NOT NULL AND ${t.promotionTitleEn} IS NOT NULL AND ${t.promotionPercentage} BETWEEN 1 AND 99
          AND ${t.unitPriceToman} = ${t.listUnitPriceToman} - floor(${t.listUnitPriceToman} * ${t.promotionPercentage} / 100))`,
    ),
  ],
);

// Append-only (enforced by a trigger in the immutability migration).
export const orderStateHistory = pgTable(
  "order_state_history",
  {
    id: uuidPk(),
    orderId: uuid()
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    fromState: orderStateEnum(),
    toState: orderStateEnum().notNull(),
    actorType: actorTypeEnum().notNull(),
    actorUserId: uuid().references(() => users.id, { onDelete: "restrict" }),
    reason: text(),
    correlationId: text(),
    createdAt: createdAt(),
  },
  (t) => [
    index("order_state_history_order_idx").on(t.orderId, t.createdAt),
    // Analytics dates a reversal by the history row that moved the order to `cancelled`.
    index("order_state_history_to_state_idx").on(t.toState, t.createdAt, t.orderId),
    check(
      "order_state_history_actor_consistent",
      sql`${t.actorType} = 'system' OR ${t.actorUserId} IS NOT NULL`,
    ),
  ],
);

// A pending request is a flag (shipment is blocked), not an order state. Shoppers cannot withdraw it.
export const orderCancellationRequests = pgTable(
  "order_cancellation_requests",
  {
    id: uuidPk(),
    orderId: uuid()
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    requestedBy: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    reason: text().notNull(),
    note: text(),
    status: cancellationRequestStatusEnum().notNull().default("pending"),
    decidedBy: uuid().references(() => users.id, { onDelete: "restrict" }),
    decidedAt: timestamptz(),
    rejectionReason: text(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("order_cancellation_requests_one_pending_unique")
      .on(t.orderId)
      .where(sql`${t.status} = 'pending'`),
    index("order_cancellation_requests_order_idx").on(t.orderId),
    index("order_cancellation_requests_requested_by_idx").on(t.requestedBy),
    index("order_cancellation_requests_decided_by_idx").on(t.decidedBy),
    index("order_cancellation_requests_queue_idx")
      .on(t.createdAt)
      .where(sql`${t.status} = 'pending'`),
    check("order_cancellation_requests_reason_not_blank", sql`btrim(${t.reason}) <> ''`),
    check(
      "order_cancellation_requests_decision_consistent",
      sql`(${t.status} = 'pending' AND ${t.decidedBy} IS NULL AND ${t.decidedAt} IS NULL)
        OR (${t.status} <> 'pending' AND ${t.decidedBy} IS NOT NULL AND ${t.decidedAt} IS NOT NULL)`,
    ),
    check(
      "order_cancellation_requests_rejection_reason",
      sql`${t.status} <> 'rejected' OR btrim(coalesce(${t.rejectionReason}, '')) <> ''`,
    ),
  ],
);

// Pre-shipment, fulfillment-only corrections. Stores the full resulting destination; the latest row
// is the active one. Never touches the original snapshot, lines, prices, or totals.
export const orderDeliveryCorrections = pgTable(
  "order_delivery_corrections",
  {
    id: uuidPk(),
    orderId: uuid()
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    correctedBy: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    reason: text().notNull(),
    deliveryProvince: text().notNull(),
    deliveryCity: text().notNull(),
    deliveryPostalCode: text().notNull(),
    deliveryAddressText: text().notNull(),
    recipientPhone: text().notNull(),
    recipientGivenName: text(),
    recipientFamilyName: text(),
    createdAt: createdAt(),
  },
  (t) => [
    index("order_delivery_corrections_order_idx").on(t.orderId, t.createdAt.desc()),
    check("order_delivery_corrections_province_key", provinceKeyCondition(t.deliveryProvince)),
    check("order_delivery_corrections_postal_code_format", sql`${t.deliveryPostalCode} ~ '^[0-9]{10}$'`),
    check("order_delivery_corrections_reason_not_blank", sql`btrim(${t.reason}) <> ''`),
  ],
);

export type Order = typeof orders.$inferSelect;
