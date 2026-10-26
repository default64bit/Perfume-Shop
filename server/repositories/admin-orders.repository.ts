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
}

/** A paid order awaiting processing, or a cancelled order that was paid and is waiting for its refund. */
const needsAction = or(eq(orders.state, "paid"), and(eq(orders.state, "cancelled"), isNotNull(orders.paidAt)))!;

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

/** One page of the list and the number of matching orders; needs-action is oldest first, All newest first. */
export async function listOrders(db: Executor, filter: OrderFilter, page: { offset: number; limit: number }): Promise<{ rows: AdminOrderRecord[]; total: number }> {
  const where = and(...conditions(filter));
  const order = filter.tab === "needs-action" ? [asc(orders.createdAt), asc(orders.id)] : [desc(orders.createdAt), desc(orders.id)];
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

/** Every order that needs action, whatever the search or filter: the tab's count and the nav badge. */
export async function countNeedsAction(db: Executor): Promise<number> {
  const [row] = await db.select({ n: count() }).from(orders).where(needsAction);
  return row?.n ?? 0;
}
