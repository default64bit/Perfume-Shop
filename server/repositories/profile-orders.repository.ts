import { and, asc, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import type { Executor } from "../database/types";
import {
  orderCancellationRequests,
  orderDeliveryCorrections,
  orderItems,
  orderRefunds,
  orderStateHistory,
  orders,
  refundDestinations,
  paymentAttempts,
  paymentIntents,
  paymentReconciliationCases,
  shopSettings,
  walletHolds,
} from "../database/schema";
import type { OrderState } from "../../shared/constants/database-enums";
import type { KeysetPosition } from "../utils/keyset-cursor";
import { UNDER_REVIEW_REASONS } from "./wallet.repository";

// The shopper's own orders as the profile reads them: the list page, and everything the order dialog
// shows. Every read is scoped to the owner in SQL, so another user's order is simply absent.

const timestampText = (value: unknown) => sql<string>`to_char(${value} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

export interface ListedOrder {
  id: string;
  orderNumber: number;
  state: OrderState;
  paidAt: Date | null;
  createdAt: Date;
  createdAtKey: string;
  payableTotalToman: number;
}

/** Up to `limit` of the user's orders, newest first, after the cursor position; optionally of one state. */
export async function orderPage(db: Executor, userId: string, state: OrderState | undefined, after: KeysetPosition | null, limit: number): Promise<ListedOrder[]> {
  return db
    .select({
      id: orders.id,
      orderNumber: orders.orderNumber,
      state: orders.state,
      paidAt: orders.paidAt,
      createdAt: orders.createdAt,
      createdAtKey: timestampText(orders.createdAt),
      payableTotalToman: orders.payableTotalToman,
    })
    .from(orders)
    .where(
      and(
        eq(orders.userId, userId),
        state ? eq(orders.state, state) : undefined,
        after ? sql`(${orders.createdAt}, ${orders.id}) < (${after.createdAt}::timestamptz, ${after.id}::uuid)` : undefined,
      ),
    )
    .orderBy(desc(orders.createdAt), desc(orders.id))
    .limit(limit);
}

/** How many of the user's orders are in each state; a state with none is absent. */
export async function orderCountsByState(db: Executor, userId: string): Promise<{ state: OrderState; count: number }[]> {
  return db
    .select({ state: orders.state, count: sql<number>`count(*)::int` })
    .from(orders)
    .where(eq(orders.userId, userId))
    .groupBy(orders.state);
}

export interface LineRow {
  orderId: string;
  perfumeNameFa: string;
  perfumeNameEn: string;
  sizeMl: number;
  quantity: number;
  lineSubtotalToman: number;
  listUnitPriceToman: number;
  promotionPercentage: number | null;
  imageObjectKey: string;
}

/** The lines of the given orders in a stable order (name, then size). */
export async function linesOf(db: Executor, orderIds: string[]): Promise<LineRow[]> {
  if (orderIds.length === 0) return [];
  return db
    .select({
      orderId: orderItems.orderId,
      perfumeNameFa: orderItems.perfumeNameFa,
      perfumeNameEn: orderItems.perfumeNameEn,
      sizeMl: orderItems.sizeMl,
      quantity: orderItems.quantity,
      lineSubtotalToman: orderItems.lineSubtotalToman,
      listUnitPriceToman: orderItems.listUnitPriceToman,
      promotionPercentage: orderItems.promotionPercentage,
      imageObjectKey: orderItems.imageObjectKey,
    })
    .from(orderItems)
    .where(inArray(orderItems.orderId, orderIds))
    .orderBy(asc(orderItems.perfumeNameEn), asc(orderItems.sizeMl), asc(orderItems.id));
}

export interface ListPaymentFacts {
  deadlineAt: Date;
  intentStatus: "open" | "settled" | "expired" | "cancelled";
  underReview: boolean;
}

/** The order's payment deadline, status and whether a case leaves it unknown, for each of the given orders that has an intent. */
export async function paymentFactsOf(db: Executor, orderIds: string[]): Promise<Map<string, ListPaymentFacts>> {
  if (orderIds.length === 0) return new Map();
  const intents = await db
    .select({ id: paymentIntents.id, orderId: paymentIntents.orderId, deadlineAt: paymentIntents.deadlineAt, status: paymentIntents.status })
    .from(paymentIntents)
    .where(and(eq(paymentIntents.kind, "order"), inArray(paymentIntents.orderId, orderIds)));
  if (intents.length === 0) return new Map();
  const cases = await db
    .select({ intentId: paymentReconciliationCases.paymentIntentId })
    .from(paymentReconciliationCases)
    .where(and(inArray(paymentReconciliationCases.paymentIntentId, intents.map((intent) => intent.id)), eq(paymentReconciliationCases.status, "open"), inArray(paymentReconciliationCases.reason, [...UNDER_REVIEW_REASONS])));
  const reviewing = new Set(cases.map((row) => row.intentId));
  return new Map(intents.map((intent) => [intent.orderId!, { deadlineAt: intent.deadlineAt, intentStatus: intent.status, underReview: reviewing.has(intent.id) }]));
}

export interface RefundFacts {
  method: "wallet" | "bank_transfer";
  amountToman: number;
  completedAt: Date | null;
  hasDestination: boolean;
  reference: string | null;
  /** What the shopper supplied: its kind and when, never the value. */
  destination: { kind: "card" | "iban"; addedAt: Date } | null;
}

/** The order's refund record (one per order) for each of the given orders that has one. */
export async function refundsOf(db: Executor, orderIds: string[]): Promise<Map<string, RefundFacts>> {
  if (orderIds.length === 0) return new Map();
  const rows = await db
    .select({
      orderId: orderRefunds.orderId,
      method: orderRefunds.method,
      amountToman: orderRefunds.amountToman,
      completedAt: orderRefunds.completedAt,
      destinationId: orderRefunds.refundDestinationId,
      reference: orderRefunds.externalReference,
      destinationKind: refundDestinations.kind,
      destinationAddedAt: refundDestinations.createdAt,
    })
    .from(orderRefunds)
    .leftJoin(refundDestinations, eq(refundDestinations.id, orderRefunds.refundDestinationId))
    .where(inArray(orderRefunds.orderId, orderIds));
  return new Map(
    rows.map((row) => [
      row.orderId,
      {
        method: row.method,
        amountToman: row.amountToman,
        completedAt: row.completedAt,
        hasDestination: row.destinationId !== null,
        reference: row.reference,
        destination: row.destinationKind && row.destinationAddedAt ? { kind: row.destinationKind, addedAt: row.destinationAddedAt } : null,
      },
    ]),
  );
}

export interface OrderRecord {
  id: string;
  orderNumber: number;
  state: OrderState;
  createdAt: Date;
  paidAt: Date | null;
  trackingCode: string | null;
  purchaserGivenName: string;
  purchaserFamilyName: string;
  purchaserPhone: string;
  extraPhone: string | null;
  deliveryProvince: string;
  deliveryCity: string;
  deliveryPostalCode: string;
  deliveryAddressText: string;
  recipientPhone: string;
  recipientGivenName: string | null;
  recipientFamilyName: string | null;
  merchandiseSubtotalToman: number;
  listSubtotalToman: number;
  promotionSavingsToman: number;
  discountCode: string | null;
  discountToman: number;
  freeDeliveryApplied: boolean;
  deliveryChargeToman: number;
  giftWrapSelected: boolean;
  giftWrapFeeToman: number;
  payableTotalToman: number;
}

/** The order, only when it belongs to the user: another user's id reads as absent. */
export async function findOrder(db: Executor, userId: string, orderId: string): Promise<OrderRecord | undefined> {
  const [row] = await db
    .select({
      id: orders.id,
      orderNumber: orders.orderNumber,
      state: orders.state,
      createdAt: orders.createdAt,
      paidAt: orders.paidAt,
      trackingCode: orders.trackingCode,
      purchaserGivenName: orders.purchaserGivenName,
      purchaserFamilyName: orders.purchaserFamilyName,
      purchaserPhone: orders.purchaserPhoneSnapshot,
      extraPhone: orders.extraPhone,
      deliveryProvince: orders.deliveryProvince,
      deliveryCity: orders.deliveryCity,
      deliveryPostalCode: orders.deliveryPostalCode,
      deliveryAddressText: orders.deliveryAddressText,
      recipientPhone: orders.recipientPhone,
      recipientGivenName: orders.recipientGivenName,
      recipientFamilyName: orders.recipientFamilyName,
      merchandiseSubtotalToman: orders.merchandiseSubtotalToman,
      listSubtotalToman: orders.listSubtotalToman,
      promotionSavingsToman: orders.promotionSavingsToman,
      discountCode: orders.discountCode,
      discountToman: orders.discountToman,
      freeDeliveryApplied: orders.freeDeliveryApplied,
      deliveryChargeToman: orders.deliveryChargeToman,
      giftWrapSelected: orders.giftWrapSelected,
      giftWrapFeeToman: orders.giftWrapFeeToman,
      payableTotalToman: orders.payableTotalToman,
    })
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.userId, userId)))
    .limit(1);
  return row ? { ...row, orderNumber: Number(row.orderNumber) } : undefined;
}

export interface CorrectedDestination {
  createdAt: Date;
  deliveryProvince: string;
  deliveryCity: string;
  deliveryPostalCode: string;
  deliveryAddressText: string;
  recipientPhone: string;
  recipientGivenName: string | null;
  recipientFamilyName: string | null;
}

/** The latest pre-shipment correction, whose full destination replaces the snapshot's. */
export async function latestCorrection(db: Executor, orderId: string): Promise<CorrectedDestination | undefined> {
  const [row] = await db
    .select({
      createdAt: orderDeliveryCorrections.createdAt,
      deliveryProvince: orderDeliveryCorrections.deliveryProvince,
      deliveryCity: orderDeliveryCorrections.deliveryCity,
      deliveryPostalCode: orderDeliveryCorrections.deliveryPostalCode,
      deliveryAddressText: orderDeliveryCorrections.deliveryAddressText,
      recipientPhone: orderDeliveryCorrections.recipientPhone,
      recipientGivenName: orderDeliveryCorrections.recipientGivenName,
      recipientFamilyName: orderDeliveryCorrections.recipientFamilyName,
    })
    .from(orderDeliveryCorrections)
    .where(eq(orderDeliveryCorrections.orderId, orderId))
    .orderBy(desc(orderDeliveryCorrections.createdAt), desc(orderDeliveryCorrections.id))
    .limit(1);
  return row;
}

/** The global tracking URL prefix, or null when none is configured. */
export async function trackingPrefix(db: Executor): Promise<string | null> {
  const [row] = await db.select({ prefix: shopSettings.trackingUrlPrefix }).from(shopSettings).where(eq(shopSettings.id, 1)).limit(1);
  return row?.prefix ?? null;
}

/** The wallet funds an order has on hold right now, or 0. */
export async function activeHoldAmount(db: Executor, orderId: string): Promise<number> {
  const [row] = await db.select({ amountToman: walletHolds.amountToman }).from(walletHolds).where(and(eq(walletHolds.orderId, orderId), eq(walletHolds.status, "active"))).limit(1);
  return row?.amountToman ?? 0;
}

/** The verified bank payment of an order: its amount and the provider's reference. */
export async function succeededPayment(db: Executor, orderId: string): Promise<{ amountToman: number; reference: string | null } | undefined> {
  const [row] = await db
    .select({ amountToman: paymentAttempts.amountToman, reference: paymentAttempts.providerReference })
    .from(paymentAttempts)
    .innerJoin(paymentIntents, eq(paymentIntents.id, paymentAttempts.intentId))
    .where(and(eq(paymentIntents.orderId, orderId), eq(paymentIntents.kind, "order"), eq(paymentAttempts.status, "succeeded")))
    .limit(1);
  return row;
}

/** Manual returns an admin recorded for money the bank took after the order had ended. */
export async function manualReturns(db: Executor, orderId: string): Promise<{ amountToman: number; at: Date; reference: string | null }[]> {
  const rows = await db
    .select({ amountToman: paymentReconciliationCases.confirmedAmountToman, at: paymentReconciliationCases.resolvedAt, reference: paymentReconciliationCases.externalReference })
    .from(paymentReconciliationCases)
    .innerJoin(paymentIntents, eq(paymentIntents.id, paymentReconciliationCases.paymentIntentId))
    .where(and(eq(paymentIntents.orderId, orderId), eq(paymentReconciliationCases.status, "resolved"), eq(paymentReconciliationCases.resolution, "manual_return"), isNotNull(paymentReconciliationCases.confirmedAmountToman)))
    .orderBy(asc(paymentReconciliationCases.resolvedAt));
  return rows.map((row) => ({ amountToman: row.amountToman!, at: row.at!, reference: row.reference }));
}

/** When the order reached each state after its creation, from its history (the first row of each state). */
export async function stateDates(db: Executor, orderId: string): Promise<{ state: OrderState; at: Date }[]> {
  return db
    .select({ state: orderStateHistory.toState, at: sql<Date>`min(${orderStateHistory.createdAt})` })
    .from(orderStateHistory)
    .where(eq(orderStateHistory.orderId, orderId))
    .groupBy(orderStateHistory.toState);
}

export interface RequestFacts {
  latest: { status: "pending" | "approved" | "rejected"; requestedAt: Date; rejectionReason: string | null } | null;
  count: number;
  pending: boolean;
}

/** The order's cancellation requests: the latest, how many there were, and whether one is open. */
export async function cancellationRequests(db: Executor, orderId: string): Promise<RequestFacts> {
  const rows = await db
    .select({ status: orderCancellationRequests.status, requestedAt: orderCancellationRequests.createdAt, rejectionReason: orderCancellationRequests.rejectionReason })
    .from(orderCancellationRequests)
    .where(eq(orderCancellationRequests.orderId, orderId))
    .orderBy(desc(orderCancellationRequests.createdAt), desc(orderCancellationRequests.id));
  return { latest: rows[0] ?? null, count: rows.length, pending: rows.some((row) => row.status === "pending") };
}
