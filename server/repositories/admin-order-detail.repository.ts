import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { Executor } from "../database/types";
import {
  adminAuditEvents,
  discountReservations,
  orderCancellationRequests,
  orderDeliveryCorrections,
  orderItems,
  orderRefunds,
  orderStateHistory,
  orders,
  paymentAttempts,
  paymentIntents,
  paymentReconciliationCases,
  refundDestinations,
  users,
  walletHolds,
  walletLedgerEntries,
} from "../database/schema";
import type { OrderState } from "../../shared/constants/database-enums";

// What the admin order detail reads and the three fulfillment writes beyond the central transition
// (admin-orders spec). Reads never write and never expire anything.

export interface DetailOrder {
  id: string;
  orderNumber: number;
  userId: string;
  state: OrderState;
  checkoutLocale: "fa" | "en";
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
  discountCode: string | null;
  discountPercentage: number | null;
  discountToman: number;
  freeDeliveryApplied: boolean;
  freeDeliveryThresholdToman: number;
  deliveryChargeToman: number;
  giftWrapSelected: boolean;
  giftWrapFeeToman: number;
  payableTotalToman: number;
  purchaserDisabled: boolean;
}

export async function findOrder(db: Executor, orderId: string): Promise<DetailOrder | undefined> {
  const [row] = await db
    .select({
      id: orders.id,
      orderNumber: orders.orderNumber,
      userId: orders.userId,
      state: orders.state,
      checkoutLocale: orders.checkoutLocale,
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
      discountCode: orders.discountCode,
      discountPercentage: orders.discountPercentage,
      discountToman: orders.discountToman,
      freeDeliveryApplied: orders.freeDeliveryApplied,
      freeDeliveryThresholdToman: orders.freeDeliveryThresholdToman,
      deliveryChargeToman: orders.deliveryChargeToman,
      giftWrapSelected: orders.giftWrapSelected,
      giftWrapFeeToman: orders.giftWrapFeeToman,
      payableTotalToman: orders.payableTotalToman,
      purchaserDisabled: sql<boolean>`${users.status} = 'disabled'`,
    })
    .from(orders)
    .innerJoin(users, eq(users.id, orders.userId))
    .where(eq(orders.id, orderId))
    .limit(1);
  return row ? { ...row, orderNumber: Number(row.orderNumber) } : undefined;
}

export interface DetailLine {
  perfumeNameFa: string;
  perfumeNameEn: string;
  sizeMl: number;
  quantity: number;
  unitPriceToman: number;
  lineSubtotalToman: number;
  imageObjectKey: string;
}

export async function linesOf(db: Executor, orderId: string): Promise<DetailLine[]> {
  return db
    .select({
      perfumeNameFa: orderItems.perfumeNameFa,
      perfumeNameEn: orderItems.perfumeNameEn,
      sizeMl: orderItems.sizeMl,
      quantity: orderItems.quantity,
      unitPriceToman: orderItems.unitPriceToman,
      lineSubtotalToman: orderItems.lineSubtotalToman,
      imageObjectKey: orderItems.imageObjectKey,
    })
    .from(orderItems)
    .where(eq(orderItems.orderId, orderId))
    .orderBy(asc(orderItems.perfumeNameEn), asc(orderItems.sizeMl), asc(orderItems.id));
}

/** The given and family name of each account, for the actors named in the timeline. */
export async function namesOf(db: Executor, userIds: string[]): Promise<Map<string, string | null>> {
  if (userIds.length === 0) return new Map();
  const rows = await db.select({ id: users.id, givenName: users.givenName, familyName: users.familyName }).from(users).where(inArray(users.id, [...new Set(userIds)]));
  return new Map(rows.map((row) => [row.id, [row.givenName, row.familyName].filter(Boolean).join(" ") || null]));
}

export interface CorrectionRow {
  id: string;
  createdAt: Date;
  correctedBy: string;
  reason: string;
  deliveryProvince: string;
  deliveryCity: string;
  deliveryPostalCode: string;
  deliveryAddressText: string;
  recipientPhone: string;
  recipientGivenName: string | null;
  recipientFamilyName: string | null;
}

/** Every correction, newest first (the first row is the active destination). */
export async function correctionsOf(db: Executor, orderId: string): Promise<CorrectionRow[]> {
  return db
    .select({
      id: orderDeliveryCorrections.id,
      createdAt: orderDeliveryCorrections.createdAt,
      correctedBy: orderDeliveryCorrections.correctedBy,
      reason: orderDeliveryCorrections.reason,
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
    .orderBy(desc(orderDeliveryCorrections.createdAt), desc(orderDeliveryCorrections.id));
}

export interface RequestRow {
  id: string;
  requestedBy: string;
  reason: string;
  note: string | null;
  status: "pending" | "approved" | "rejected";
  createdAt: Date;
  decidedBy: string | null;
  decidedAt: Date | null;
  rejectionReason: string | null;
}

export async function requestsOf(db: Executor, orderId: string): Promise<RequestRow[]> {
  return db
    .select({
      id: orderCancellationRequests.id,
      requestedBy: orderCancellationRequests.requestedBy,
      reason: orderCancellationRequests.reason,
      note: orderCancellationRequests.note,
      status: orderCancellationRequests.status,
      createdAt: orderCancellationRequests.createdAt,
      decidedBy: orderCancellationRequests.decidedBy,
      decidedAt: orderCancellationRequests.decidedAt,
      rejectionReason: orderCancellationRequests.rejectionReason,
    })
    .from(orderCancellationRequests)
    .where(eq(orderCancellationRequests.orderId, orderId))
    .orderBy(desc(orderCancellationRequests.createdAt), desc(orderCancellationRequests.id));
}

export interface HistoryRow {
  id: string;
  toState: OrderState;
  actorType: "user" | "admin" | "system";
  actorUserId: string | null;
  reason: string | null;
  createdAt: Date;
}

export async function historyOf(db: Executor, orderId: string): Promise<HistoryRow[]> {
  return db
    .select({
      id: orderStateHistory.id,
      toState: orderStateHistory.toState,
      actorType: orderStateHistory.actorType,
      actorUserId: orderStateHistory.actorUserId,
      reason: orderStateHistory.reason,
      createdAt: orderStateHistory.createdAt,
    })
    .from(orderStateHistory)
    .where(eq(orderStateHistory.orderId, orderId))
    .orderBy(desc(orderStateHistory.createdAt), desc(orderStateHistory.id));
}

export interface WalletFacts {
  /** What the wallet paid (the order debit as a positive amount), or 0. */
  debited: number;
  hold: { amountToman: number; status: "active" | "consumed" | "released" } | null;
}

export async function walletFactsOf(db: Executor, orderId: string): Promise<WalletFacts> {
  const [debit] = await db
    .select({ amountToman: walletLedgerEntries.amountToman })
    .from(walletLedgerEntries)
    .where(and(eq(walletLedgerEntries.orderId, orderId), eq(walletLedgerEntries.type, "order_debit")))
    .limit(1);
  const [hold] = await db.select({ amountToman: walletHolds.amountToman, status: walletHolds.status }).from(walletHolds).where(eq(walletHolds.orderId, orderId)).limit(1);
  return { debited: debit ? -debit.amountToman : 0, hold: hold ?? null };
}

export interface AttemptRow {
  id: string;
  sequence: number;
  status: string;
  providerReference: string | null;
  redirectedAt: Date | null;
  callbackReceivedAt: Date | null;
  verifiedAt: Date | null;
  updatedAt: Date;
}

export interface IntentFacts {
  id: string;
  amountToman: number;
  deadlineAt: Date;
  redirectCount: number;
  attempts: AttemptRow[];
}

/** The order's bank intent with its attempts (oldest first), or undefined for a wallet-only order. */
export async function intentOf(db: Executor, orderId: string): Promise<IntentFacts | undefined> {
  const [intent] = await db
    .select({ id: paymentIntents.id, amountToman: paymentIntents.amountToman, deadlineAt: paymentIntents.deadlineAt, redirectCount: paymentIntents.redirectCount })
    .from(paymentIntents)
    .where(and(eq(paymentIntents.orderId, orderId), eq(paymentIntents.kind, "order")))
    .limit(1);
  if (!intent) return undefined;
  const attempts = await db
    .select({
      id: paymentAttempts.id,
      sequence: paymentAttempts.sequence,
      status: paymentAttempts.status,
      providerReference: paymentAttempts.providerReference,
      redirectedAt: paymentAttempts.redirectedAt,
      callbackReceivedAt: paymentAttempts.callbackReceivedAt,
      verifiedAt: paymentAttempts.verifiedAt,
      updatedAt: paymentAttempts.updatedAt,
    })
    .from(paymentAttempts)
    .where(eq(paymentAttempts.intentId, intent.id))
    .orderBy(asc(paymentAttempts.sequence));
  return { ...intent, attempts };
}

export async function reservationStatusOf(db: Executor, orderId: string): Promise<"reserved" | "consumed" | "released" | null> {
  const [row] = await db.select({ status: discountReservations.status }).from(discountReservations).where(eq(discountReservations.orderId, orderId)).limit(1);
  return row?.status ?? null;
}

export interface CaseRow {
  id: string;
  reason: string;
  status: "open" | "resolved";
  expectedAmountToman: number;
  openedAt: Date;
  resolution: string | null;
  resolvedBy: string | null;
  resolvedAt: Date | null;
}

export async function casesOf(db: Executor, orderId: string): Promise<CaseRow[]> {
  return db
    .select({
      id: paymentReconciliationCases.id,
      reason: paymentReconciliationCases.reason,
      status: paymentReconciliationCases.status,
      expectedAmountToman: paymentReconciliationCases.expectedAmountToman,
      openedAt: paymentReconciliationCases.openedAt,
      resolution: paymentReconciliationCases.resolution,
      resolvedBy: paymentReconciliationCases.resolvedBy,
      resolvedAt: paymentReconciliationCases.resolvedAt,
    })
    .from(paymentReconciliationCases)
    .innerJoin(paymentIntents, eq(paymentIntents.id, paymentReconciliationCases.paymentIntentId))
    .where(eq(paymentIntents.orderId, orderId))
    .orderBy(asc(paymentReconciliationCases.openedAt));
}

export interface RefundRow {
  id: string;
  method: "wallet" | "bank_transfer";
  amountToman: number;
  hasDestination: boolean;
  detailsAddedAt: Date | null;
  destinationKind: "card" | "iban" | null;
  approvedAt: Date;
  completedAt: Date | null;
  completedBy: string | null;
  externalReference: string | null;
  transferredOn: string | null;
}

export async function refundOf(db: Executor, orderId: string): Promise<RefundRow | undefined> {
  const [row] = await db
    .select({
      id: orderRefunds.id,
      method: orderRefunds.method,
      amountToman: orderRefunds.amountToman,
      destinationId: orderRefunds.refundDestinationId,
      detailsAddedAt: refundDestinations.createdAt,
      destinationKind: refundDestinations.kind,
      approvedAt: orderRefunds.approvedAt,
      completedAt: orderRefunds.completedAt,
      completedBy: orderRefunds.completedBy,
      externalReference: orderRefunds.externalReference,
      transferredOn: orderRefunds.transferredOn,
    })
    .from(orderRefunds)
    .leftJoin(refundDestinations, eq(refundDestinations.id, orderRefunds.refundDestinationId))
    .where(eq(orderRefunds.orderId, orderId))
    .limit(1);
  return row ? { id: row.id, method: row.method, amountToman: row.amountToman, hasDestination: row.destinationId !== null, detailsAddedAt: row.detailsAddedAt, destinationKind: row.destinationKind, approvedAt: row.approvedAt, completedAt: row.completedAt, completedBy: row.completedBy, externalReference: row.externalReference, transferredOn: row.transferredOn } : undefined;
}

export interface TrackingEdit {
  id: string;
  actorUserId: string | null;
  at: Date;
  trackingCode: string | null;
}

/**
 * Tracking edits have no table of their own; the audit event `order.update_tracking` is the only record of
 * who changed the code and when, so the timeline reads those events (the one timeline source that is not an
 * order record; recorded in the decision log).
 */
export async function trackingEditsOf(db: Executor, orderId: string): Promise<TrackingEdit[]> {
  const rows = await db
    .select({ id: adminAuditEvents.id, actorUserId: adminAuditEvents.actorUserId, at: adminAuditEvents.createdAt, summary: adminAuditEvents.changeSummary })
    .from(adminAuditEvents)
    .where(and(eq(adminAuditEvents.action, "order.update_tracking"), eq(adminAuditEvents.entityType, "order"), eq(adminAuditEvents.entityId, orderId), eq(adminAuditEvents.outcome, "success")))
    .orderBy(asc(adminAuditEvents.createdAt));
  return rows.map((row) => {
    const next = (row.summary as { new?: unknown } | null)?.new;
    return { id: row.id, actorUserId: row.actorUserId, at: row.at, trackingCode: typeof next === "string" ? next : null };
  });
}

export interface Destination {
  recipientGivenName: string | null;
  recipientFamilyName: string | null;
  recipientPhone: string;
  deliveryProvince: string;
  deliveryCity: string;
  deliveryPostalCode: string;
  deliveryAddressText: string;
}

/** The destination in force: the latest correction, otherwise the checkout snapshot. Run inside the order's lock. */
export async function activeDestination(tx: Executor, orderId: string): Promise<Destination | undefined> {
  const [correction] = await correctionsOf(tx, orderId);
  if (correction) return correction;
  const [snapshot] = await tx
    .select({
      recipientGivenName: orders.recipientGivenName,
      recipientFamilyName: orders.recipientFamilyName,
      recipientPhone: orders.recipientPhone,
      deliveryProvince: orders.deliveryProvince,
      deliveryCity: orders.deliveryCity,
      deliveryPostalCode: orders.deliveryPostalCode,
      deliveryAddressText: orders.deliveryAddressText,
    })
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1);
  return snapshot;
}

export async function insertCorrection(tx: Executor, row: Destination & { orderId: string; correctedBy: string; reason: string }): Promise<void> {
  await tx.insert(orderDeliveryCorrections).values(row);
}

export async function setTrackingCode(tx: Executor, orderId: string, code: string | null): Promise<void> {
  await tx.update(orders).set({ trackingCode: code }).where(eq(orders.id, orderId));
}

export interface NotificationOrder {
  orderNumber: number;
  locale: "fa" | "en";
  phone: string;
  trackingCode: string | null;
}

/** What the order's SMS needs: the number, the checkout locale and the purchaser phone snapshotted at creation. */
export async function notificationOrder(tx: Executor, orderId: string): Promise<NotificationOrder | undefined> {
  const [row] = await tx
    .select({ orderNumber: orders.orderNumber, locale: orders.checkoutLocale, phone: orders.purchaserPhoneSnapshot, trackingCode: orders.trackingCode })
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1);
  return row ? { ...row, orderNumber: Number(row.orderNumber) } : undefined;
}

export async function trackingCodeOf(tx: Executor, orderId: string): Promise<string | null> {
  const [row] = await tx.select({ code: orders.trackingCode }).from(orders).where(eq(orders.id, orderId)).limit(1);
  return row?.code ?? null;
}
