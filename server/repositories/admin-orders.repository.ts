import { and, asc, count, desc, eq, exists, isNotNull, or, sql, type SQL } from "drizzle-orm";
import type { Executor } from "../database/types";
import { orderCancellationRequests, orderDeliveryCorrections, orderItems, orderRefunds, orders, paymentAttempts, paymentIntents, paymentReconciliationCases, users, walletLedgerEntries } from "../database/schema";
import type { OrderState } from "../../shared/constants/database-enums";
import type { OrderFilterFlag, OrderListTab } from "../../shared/schemas/admin-orders";
import { normalizedText } from "./name-search";

// The admin Orders list (admin-orders spec "Orders list"): the queue and the full list with search and
// filters, read-only and without any lazy expiry. Every flag is derived from the order's own records.

export interface OrderFilter {
  tab: OrderListTab;
  state?: OrderState;
  /** An exact purchaser or recipient phone (E.164). */
  phoneE164?: string;
  /** An exact order number; -1 stands for digits that cannot be a number (nothing matches). */
  orderNumber?: number;
  /** `%text%` already escaped, matched against the normalized purchaser and recipient names. */
  namePattern?: string;
  /** Orders created at or after this instant. */
  from?: Date;
  /** Orders created before this instant. */
  toExclusive?: Date;
  flag?: OrderFilterFlag;
  /** The All tab oldest first. */
  oldestFirst?: boolean;
}

/** A paid order awaiting processing. */
const paidAwaitingProcessing = eq(orders.state, "paid");
/** A cancelled order that was paid and is waiting for its refund to be completed. */
const refundAwaitingCompletion = and(eq(orders.state, "cancelled"), isNotNull(orders.paidAt))!;
/** The Orders queue: the two parts together. */
const needsAction = or(paidAwaitingProcessing, refundAwaitingCompletion)!;

const hasPendingRequest = () => exists(sql`(SELECT 1 FROM ${orderCancellationRequests} WHERE ${orderCancellationRequests.orderId} = ${orders.id} AND ${orderCancellationRequests.status} = 'pending')`);
const hasOpenCase = () =>
  exists(
    sql`(SELECT 1 FROM ${paymentReconciliationCases} INNER JOIN ${paymentIntents} ON ${paymentIntents.id} = ${paymentReconciliationCases.paymentIntentId}
      WHERE ${paymentIntents.orderId} = ${orders.id} AND ${paymentReconciliationCases.status} = 'open')`,
  );
const hasCorrection = () => exists(sql`(SELECT 1 FROM ${orderDeliveryCorrections} WHERE ${orderDeliveryCorrections.orderId} = ${orders.id})`);
const isRefundPending = () => sql`(${orders.state} = 'cancelled' AND ${orders.paidAt} IS NOT NULL)`;
const needsRefundDetails = () =>
  exists(sql`(SELECT 1 FROM ${orderRefunds} WHERE ${orderRefunds.orderId} = ${orders.id} AND ${orderRefunds.method} = 'bank_transfer' AND ${orderRefunds.completedAt} IS NULL AND ${orderRefunds.refundDestinationId} IS NULL)`);

const flagCondition = (flag: OrderFilterFlag): SQL => {
  switch (flag) {
    case "cancellation-requested":
      return hasPendingRequest();
    case "payment-under-review":
      return hasOpenCase();
    case "refund-pending":
      return isRefundPending();
    case "delivery-corrected":
      return hasCorrection();
    case "gift-wrap":
      return eq(orders.giftWrapSelected, true);
  }
};

function conditions(filter: OrderFilter): (SQL | undefined)[] {
  const purchaser = sql`coalesce(${orders.purchaserGivenName}, '') || ' ' || coalesce(${orders.purchaserFamilyName}, '')`;
  const recipient = sql`coalesce(${orders.recipientGivenName}, '') || ' ' || coalesce(${orders.recipientFamilyName}, '')`;
  return [
    filter.tab === "needs-action" ? needsAction : filter.state ? eq(orders.state, filter.state) : undefined,
    filter.phoneE164 ? or(eq(orders.purchaserPhoneSnapshot, filter.phoneE164), eq(orders.recipientPhone, filter.phoneE164)) : undefined,
    filter.orderNumber !== undefined ? eq(orders.orderNumber, filter.orderNumber) : undefined,
    filter.namePattern ? or(sql`${normalizedText(purchaser)} LIKE ${filter.namePattern}`, sql`${normalizedText(recipient)} LIKE ${filter.namePattern}`) : undefined,
    filter.from ? sql`${orders.createdAt} >= ${filter.from.toISOString()}::timestamptz` : undefined,
    filter.toExclusive ? sql`${orders.createdAt} < ${filter.toExclusive.toISOString()}::timestamptz` : undefined,
    filter.flag ? flagCondition(filter.flag) : undefined,
  ];
}

export interface AdminOrderRecord {
  id: string;
  orderNumber: number;
  createdAt: Date;
  purchaserGivenName: string;
  purchaserFamilyName: string;
  purchaserPhone: string;
  purchaserDisabled: boolean;
  itemCount: number;
  payableTotalToman: number;
  state: OrderState;
  paidByWallet: boolean;
  paidAtBank: boolean;
  cancellationRequested: boolean;
  paymentUnderReview: boolean;
  refundPending: boolean;
  refundDetailsNeeded: boolean;
  deliveryCorrected: boolean;
  giftWrap: boolean;
}

/** One page of the list and the number of matching orders; needs-action is oldest first, All newest first unless asked oldest first. */
export async function listOrders(db: Executor, filter: OrderFilter, page: { offset: number; limit: number }): Promise<{ rows: AdminOrderRecord[]; total: number }> {
  const where = and(...conditions(filter));
  const order = filter.tab === "needs-action" || filter.oldestFirst ? [asc(orders.createdAt), asc(orders.id)] : [desc(orders.createdAt), desc(orders.id)];
  const [rows, [totalRow]] = await Promise.all([
    db
      .select({
        id: orders.id,
        orderNumber: orders.orderNumber,
        createdAt: orders.createdAt,
        purchaserGivenName: orders.purchaserGivenName,
        purchaserFamilyName: orders.purchaserFamilyName,
        purchaserPhone: orders.purchaserPhoneSnapshot,
        purchaserDisabled: sql<boolean>`${users.status} = 'disabled'`,
        itemCount: sql<number>`(SELECT coalesce(sum(${orderItems.quantity}), 0)::int FROM ${orderItems} WHERE ${orderItems.orderId} = ${orders.id})`,
        payableTotalToman: orders.payableTotalToman,
        state: orders.state,
        paidByWallet: sql<boolean>`${exists(sql`(SELECT 1 FROM ${walletLedgerEntries} WHERE ${walletLedgerEntries.orderId} = ${orders.id} AND ${walletLedgerEntries.type} = 'order_debit')`)}`,
        paidAtBank: sql<boolean>`${exists(
          sql`(SELECT 1 FROM ${paymentAttempts} INNER JOIN ${paymentIntents} ON ${paymentIntents.id} = ${paymentAttempts.intentId} WHERE ${paymentIntents.orderId} = ${orders.id} AND ${paymentAttempts.status} = 'succeeded')`,
        )}`,
        cancellationRequested: sql<boolean>`${hasPendingRequest()}`,
        paymentUnderReview: sql<boolean>`${hasOpenCase()}`,
        refundPending: sql<boolean>`${isRefundPending()}`,
        refundDetailsNeeded: sql<boolean>`${needsRefundDetails()}`,
        deliveryCorrected: sql<boolean>`${hasCorrection()}`,
        giftWrap: orders.giftWrapSelected,
      })
      .from(orders)
      .innerJoin(users, eq(users.id, orders.userId))
      .where(where)
      .orderBy(...order)
      .limit(page.limit)
      .offset(page.offset),
    db.select({ n: count() }).from(orders).where(where),
  ]);
  return { rows: rows.map((row) => ({ ...row, orderNumber: Number(row.orderNumber) })), total: totalRow?.n ?? 0 };
}

export interface BoardLineRecord {
  nameFa: string;
  nameEn: string;
  sizeMl: number;
  quantity: number;
  imageObjectKey: string | null;
}

export interface BoardCardRecord extends AdminOrderRecord {
  stateSince: Date;
  recipientGivenName: string | null;
  recipientFamilyName: string | null;
  deliveryCity: string;
  deliveryProvince: string;
  trackingCode: string | null;
  paymentDeadline: Date | null;
  lines: BoardLineRecord[] | null;
  lineCount: number | null;
  refundMethod: "wallet" | "bank_transfer" | null;
  refundAmountToman: number | null;
}

const toDate = (value: unknown) => (value === null || value === undefined ? null : new Date(value as string));

/**
 * One Board column (admin-orders spec "Board view"): the orders in `state` matching the list's search and
 * filters, Paid and Processing oldest first and the rest newest first, with what that state's card shows.
 * The lines are read only for Paid and Processing. Read-only, like the list.
 */
export async function listBoardColumn(db: Executor, state: OrderState, filter: Omit<OrderFilter, "tab" | "state" | "oldestFirst">, page: { offset: number; limit: number }): Promise<{ rows: BoardCardRecord[]; total: number }> {
  const where = and(...conditions({ ...filter, tab: "all", state }));
  const oldestFirst = state === "paid" || state === "processing";
  const order = oldestFirst ? [asc(orders.createdAt), asc(orders.id)] : [desc(orders.createdAt), desc(orders.id)];
  const withLines = state === "paid" || state === "processing";
  // The active destination: the latest correction, otherwise the checkout snapshot.
  const latestCorrection = (column: string) =>
    sql.raw(`(SELECT c.${column} FROM order_delivery_corrections c WHERE c.order_id = "orders"."id" ORDER BY c.created_at DESC, c.id DESC LIMIT 1)`);
  const [rows, [totalRow]] = await Promise.all([
    db
      .select({
        id: orders.id,
        orderNumber: orders.orderNumber,
        createdAt: orders.createdAt,
        purchaserGivenName: orders.purchaserGivenName,
        purchaserFamilyName: orders.purchaserFamilyName,
        purchaserPhone: orders.purchaserPhoneSnapshot,
        purchaserDisabled: sql<boolean>`${users.status} = 'disabled'`,
        itemCount: sql<number>`(SELECT coalesce(sum(${orderItems.quantity}), 0)::int FROM ${orderItems} WHERE ${orderItems.orderId} = ${orders.id})`,
        payableTotalToman: orders.payableTotalToman,
        state: orders.state,
        paidByWallet: sql<boolean>`${exists(sql`(SELECT 1 FROM ${walletLedgerEntries} WHERE ${walletLedgerEntries.orderId} = ${orders.id} AND ${walletLedgerEntries.type} = 'order_debit')`)}`,
        paidAtBank: sql<boolean>`${exists(
          sql`(SELECT 1 FROM ${paymentAttempts} INNER JOIN ${paymentIntents} ON ${paymentIntents.id} = ${paymentAttempts.intentId} WHERE ${paymentIntents.orderId} = ${orders.id} AND ${paymentAttempts.status} = 'succeeded')`,
        )}`,
        cancellationRequested: sql<boolean>`${hasPendingRequest()}`,
        paymentUnderReview: sql<boolean>`${hasOpenCase()}`,
        refundPending: sql<boolean>`${isRefundPending()}`,
        refundDetailsNeeded: sql<boolean>`${needsRefundDetails()}`,
        deliveryCorrected: sql<boolean>`${hasCorrection()}`,
        giftWrap: orders.giftWrapSelected,
        // The latest history row into the current state; the placed time when there is none (Pending payment).
        stateSince: sql<Date>`coalesce((SELECT max(h.created_at) FROM order_state_history h WHERE h.order_id = ${orders.id} AND h.to_state = ${orders.state}), ${orders.createdAt})`.mapWith((value) => new Date(value as string)),
        recipientGivenName: sql<string | null>`coalesce(${latestCorrection("recipient_given_name")}, ${orders.recipientGivenName})`,
        recipientFamilyName: sql<string | null>`coalesce(${latestCorrection("recipient_family_name")}, ${orders.recipientFamilyName})`,
        deliveryCity: sql<string>`coalesce(${latestCorrection("delivery_city")}, ${orders.deliveryCity})`,
        deliveryProvince: sql<string>`coalesce(${latestCorrection("delivery_province")}, ${orders.deliveryProvince})`,
        trackingCode: orders.trackingCode,
        paymentDeadline: sql<Date | null>`(SELECT ${paymentIntents.deadlineAt} FROM ${paymentIntents} WHERE ${paymentIntents.orderId} = ${orders.id} AND ${paymentIntents.kind} = 'order' LIMIT 1)`.mapWith(toDate),
        lines: withLines
          ? sql<BoardLineRecord[]>`(SELECT coalesce(json_agg(json_build_object('nameFa', l.perfume_name_fa, 'nameEn', l.perfume_name_en, 'sizeMl', l.size_ml, 'quantity', l.quantity, 'imageObjectKey', l.image_object_key)), '[]'::json)
              FROM (SELECT * FROM ${orderItems} WHERE ${orderItems.orderId} = ${orders.id} ORDER BY ${orderItems.perfumeNameEn}, ${orderItems.sizeMl}, ${orderItems.id} LIMIT 3) l)`
          : sql<null>`NULL`,
        lineCount: withLines ? sql<number>`(SELECT count(*)::int FROM ${orderItems} WHERE ${orderItems.orderId} = ${orders.id})` : sql<null>`NULL`,
        refundMethod: sql<"wallet" | "bank_transfer" | null>`(SELECT ${orderRefunds.method} FROM ${orderRefunds} WHERE ${orderRefunds.orderId} = ${orders.id} LIMIT 1)`,
        refundAmountToman: sql<number | null>`(SELECT ${orderRefunds.amountToman} FROM ${orderRefunds} WHERE ${orderRefunds.orderId} = ${orders.id} LIMIT 1)`.mapWith((value) => (value === null ? null : Number(value))),
      })
      .from(orders)
      .innerJoin(users, eq(users.id, orders.userId))
      .where(where)
      .orderBy(...order)
      .limit(page.limit)
      .offset(page.offset),
    db.select({ n: count() }).from(orders).where(where),
  ]);
  return { rows: rows.map((row) => ({ ...row, orderNumber: Number(row.orderNumber) })), total: totalRow?.n ?? 0 };
}

export interface NeedsActionParts {
  /** Paid orders now cancelled and waiting for their refund to be completed. */
  refundsAwaitingCompletion: number;
  /** Orders in state `paid`. */
  paidAwaitingProcessing: number;
}

/** The two parts of the Orders queue, whatever the search or filter: the Dashboard's Needs attention rows 2 and 3. */
export async function countNeedsActionParts(db: Executor): Promise<NeedsActionParts> {
  const [row] = await db
    .select({
      refunds: sql<number>`count(*) FILTER (WHERE ${refundAwaitingCompletion})::int`,
      paid: sql<number>`count(*) FILTER (WHERE ${paidAwaitingProcessing})::int`,
    })
    .from(orders)
    .where(needsAction);
  return { refundsAwaitingCompletion: row?.refunds ?? 0, paidAwaitingProcessing: row?.paid ?? 0 };
}

/** Every order that needs action, whatever the search or filter: the tab's count and the nav badge (the two parts added). */
export async function countNeedsAction(db: Executor): Promise<number> {
  const parts = await countNeedsActionParts(db);
  return parts.refundsAwaitingCompletion + parts.paidAwaitingProcessing;
}

/** Refunds awaiting completion whose bank-transfer refund has no destination yet ("N waiting for bank details"). */
export async function countRefundsAwaitingBankDetails(db: Executor): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(orders)
    .where(and(refundAwaitingCompletion, needsRefundDetails()));
  return row?.n ?? 0;
}

/** When the longest-waiting refund started waiting: the latest time its order was cancelled (its last update when no history row says). Null when none waits. */
export async function oldestRefundAwaitingSince(db: Executor): Promise<Date | null> {
  const [row] = await db
    .select({
      at: sql<Date | null>`min(coalesce((SELECT max(h.created_at) FROM order_state_history h WHERE h.order_id = ${orders.id} AND h.to_state = 'cancelled'), ${orders.updatedAt}))`.mapWith((value) => (value === null ? null : new Date(value as string))),
    })
    .from(orders)
    .where(refundAwaitingCompletion);
  return row?.at ?? null;
}

/** When the longest-waiting paid order was paid. Null when none waits. */
export async function oldestPaidAwaitingSince(db: Executor): Promise<Date | null> {
  const [row] = await db
    .select({ at: sql<Date | null>`min(${orders.paidAt})`.mapWith((value) => (value === null ? null : new Date(value as string))) })
    .from(orders)
    .where(paidAwaitingProcessing);
  return row?.at ?? null;
}
