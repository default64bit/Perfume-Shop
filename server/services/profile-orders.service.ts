import { ORDER_STATES, type OrderState } from "../../shared/constants/database-enums";
import {
  ORDER_CARD_TILES,
  ORDER_LIST_PAGE_SIZE,
  STATUS_DATE_KEYS,
  type OrderCountsResponse,
  type OrderDetail,
  type OrderLine,
  type OrderListItem,
  type OrderListResponse,
  type OrderTransaction,
  type PaymentLabel,
  type StatusDateKey,
} from "../../shared/schemas/profile-orders";
import { CANCELLATION_REQUEST_LIMIT } from "../../shared/schemas/cancellation-requests";
import { trackingLink } from "../../shared/utils/shop-settings";
import type { Db } from "../database/types";
import * as outcome from "../repositories/order-outcome.repository";
import * as repository from "../repositories/profile-orders.repository";
import * as reconciliation from "../repositories/reconciliation-cases.repository";
import { DomainError, validationFailed } from "../utils/domain-errors";
import { publicMediaUrl } from "../utils/media-url";
import { decodeOrdersCursor, encodeOrdersCursor } from "../utils/orders-cursor";
import { deriveOutcome } from "./order-outcome.service";
import { expireDueIntents } from "./payment-expiry.service";

// The shopper's Orders list and order dialog (profile spec "Orders list", "Order dialog"). Both reads run
// the lazy expiry of the owner's due orders first, never call the payment provider, and only ever see the
// user's own orders: another user's order is `404`, indistinguishable from one that does not exist.

const notFound = () => new DomainError(404, "Not Found", "order_not_found");

export interface LabelFacts {
  state: OrderState;
  paidAt: Date | null;
  /** An open case leaves the payment unknown. */
  underReview: boolean;
  refund: { method: "wallet" | "bank_transfer"; completed: boolean; hasDestination: boolean } | null;
}

/**
 * The one payment label of an order, shared by the list and the dialog: what the shopper's money is doing.
 * Paid through delivery reads Paid; an order that ended without payment reads Not paid; one cancelled
 * after payment reads Refund pending (Refund details needed for a bank refund that has no destination yet)
 * until it is Refunded.
 */
export function derivePaymentLabel({ state, paidAt, underReview, refund }: LabelFacts): PaymentLabel {
  if (state === "pending_payment") return underReview ? "under_review" : "awaiting_payment";
  if (state === "refunded") return "refunded";
  if (state === "cancelled" && paidAt) return refund?.method === "bank_transfer" && !refund.completed && !refund.hasDestination ? "refund_details_needed" : "refund_pending";
  if (state === "expired" || state === "cancelled") return "not_paid";
  return "paid";
}

const lineOf = (row: repository.LineRow, mediaBaseUrl: string): OrderLine => ({
  perfumeNameFa: row.perfumeNameFa,
  perfumeNameEn: row.perfumeNameEn,
  sizeMl: row.sizeMl,
  quantity: row.quantity,
  lineSubtotalToman: row.lineSubtotalToman,
  listSubtotalToman: row.listUnitPriceToman * row.quantity,
  promotionPercentage: row.promotionPercentage,
  imageUrl: row.imageObjectKey ? publicMediaUrl(mediaBaseUrl, row.imageObjectKey) : null,
});

interface Base {
  db: Db;
  userId: string;
  mediaBaseUrl: string;
  now?: () => Date;
}

/**
 * One batch of the user's orders, newest first, 10 per batch over an opaque keyset cursor on
 * `(created_at, id)`, optionally of one state. A cursor that does not decode is a `400 validation_failed`
 * naming the cursor.
 */
export async function listProfileOrders({ db, userId, mediaBaseUrl, state, cursor, now = () => new Date() }: Base & { state?: OrderState; cursor?: string }): Promise<OrderListResponse> {
  let after = null;
  if (cursor !== undefined) {
    after = decodeOrdersCursor(cursor);
    if (!after) throw validationFailed({ cursor: ["invalid"] });
  }
  // Lazily: an order past its time is ended before it is listed.
  await expireDueIntents({ db, now }, { userId });
  // One extra row says whether another batch exists.
  const rows = await repository.orderPage(db, userId, state, after, ORDER_LIST_PAGE_SIZE + 1);
  const page = rows.slice(0, ORDER_LIST_PAGE_SIZE);
  const ids = page.map((row) => row.id);
  const [lines, payments, refunds] = await Promise.all([repository.linesOf(db, ids), repository.paymentFactsOf(db, ids), repository.refundsOf(db, ids)]);
  const linesByOrder = Map.groupBy(lines, (line) => line.orderId);
  const last = page.at(-1);
  return {
    items: page.map((row): OrderListItem => {
      const own = linesByOrder.get(row.id) ?? [];
      const payment = payments.get(row.id);
      const refund = refunds.get(row.id);
      return {
        id: row.id,
        orderNumber: Number(row.orderNumber),
        state: row.state,
        createdAt: row.createdAt.toISOString(),
        paymentLabel: derivePaymentLabel({ state: row.state, paidAt: row.paidAt, underReview: payment?.underReview ?? false, refund: refund ? { method: refund.method, completed: refund.completedAt !== null, hasDestination: refund.hasDestination } : null }),
        payableTotalToman: row.payableTotalToman,
        payBy: row.state === "pending_payment" && payment?.intentStatus === "open" ? payment.deadlineAt.toISOString() : null,
        items: own.slice(0, ORDER_CARD_TILES).map((line) => lineOf(line, mediaBaseUrl)),
        moreItems: Math.max(0, own.length - ORDER_CARD_TILES),
      };
    }),
    nextCursor: rows.length > ORDER_LIST_PAGE_SIZE && last ? encodeOrdersCursor({ createdAt: last.createdAtKey, id: last.id }) : null,
  };
}

/** How many orders the user has in total and in each state, after the lazy expiry so an overdue order counts as expired. */
export async function countProfileOrders({ db, userId, now = () => new Date() }: Pick<Base, "db" | "userId" | "now">): Promise<OrderCountsResponse> {
  await expireDueIntents({ db, now }, { userId });
  const rows = await repository.orderCountsByState(db, userId);
  const byState = Object.fromEntries(ORDER_STATES.map((state) => [state, 0])) as Record<OrderState, number>;
  for (const row of rows) byState[row.state] = row.count;
  return { total: rows.reduce((sum, row) => sum + row.count, 0), byState };
}

const DATE_STATES: Partial<Record<OrderState, StatusDateKey>> = { shipped: "shipped", delivered: "delivered", cancelled: "cancelled", refunded: "refunded", expired: "expired" };

/**
 * One order for the dialog, owner only: the snapshot, the active destination (the latest pre-shipment
 * correction, else the snapshot), tracking, the summary, the transactions, the status dates, the open or
 * latest cancellation request, and the server-computed flags the dialog's actions follow.
 */
export async function getProfileOrder({
  db,
  userId,
  orderId,
  mediaBaseUrl,
  now = () => new Date(),
  maxRedirects,
}: Base & { orderId: string; maxRedirects?: (provider: string | null) => number }): Promise<OrderDetail> {
  // Scoped to the owner's order: a stranger's id expires nothing.
  await expireDueIntents({ db, now }, { userId, orderId });
  const order = await repository.findOrder(db, userId, orderId);
  if (!order) throw notFound();
  const [lines, payment, refunds, correction, prefix, hold, walletPaid, bankPaid, returns, history, requests, returnRequest] = await Promise.all([
    repository.linesOf(db, [order.id]),
    outcome.readPaymentState(db, order.id),
    repository.refundsOf(db, [order.id]),
    repository.latestCorrection(db, order.id),
    repository.trackingPrefix(db),
    repository.activeHoldAmount(db, order.id),
    outcome.walletPaid(db, order.id),
    repository.succeededPayment(db, order.id),
    repository.manualReturns(db, order.id),
    repository.stateDates(db, order.id),
    repository.cancellationRequests(db, order.id),
    reconciliation.returnRequestOf(db, order.id),
  ]);
  const refund = refunds.get(order.id);
  const underReview = payment?.underReview ?? false;
  const paymentLabel = derivePaymentLabel({ state: order.state, paidAt: order.paidAt, underReview, refund: refund ? { method: refund.method, completed: refund.completedAt !== null, hasDestination: refund.hasDestination } : null });
  const derived = deriveOutcome({ state: order.state, paidAt: order.paidAt, payment }, now(), maxRedirects);
  const waiting = order.state === "pending_payment" && payment?.intentStatus === "open";

  const transactions: OrderTransaction[] = [];
  if (order.state === "pending_payment") {
    if (hold > 0) transactions.push({ kind: "hold", amountToman: hold });
    if (payment && waiting) transactions.push({ kind: "bank_pending", amountToman: order.payableTotalToman - hold, underReview });
  }
  if (walletPaid > 0) transactions.push({ kind: "wallet_paid", amountToman: walletPaid });
  if (bankPaid) transactions.push({ kind: "bank_paid", amountToman: bankPaid.amountToman, reference: bankPaid.reference });
  if (refund) transactions.push({ kind: "refund", method: refund.method, amountToman: refund.amountToman, completedAt: refund.completedAt?.toISOString() ?? null, reference: refund.reference });
  else if (order.state === "cancelled" && order.paidAt) transactions.push({ kind: "refund", method: null, amountToman: order.payableTotalToman, completedAt: null, reference: null });
  for (const item of returns) transactions.push({ kind: "return", amountToman: item.amountToman, at: item.at.toISOString(), reference: item.reference });

  const reached = new Map<StatusDateKey, Date>([["placed", order.createdAt]]);
  if (order.paidAt) reached.set("paid", order.paidAt);
  for (const entry of history) {
    const key = DATE_STATES[entry.state];
    if (key && !reached.has(key)) reached.set(key, new Date(entry.at));
  }
  const tracking = order.trackingCode && (order.state === "shipped" || order.state === "delivered") ? { code: order.trackingCode, url: trackingLink(prefix, order.trackingCode) } : null;
  const destination = correction ?? { ...order, recipientPhone: order.recipientPhone };
  const request = requests.latest;

  return {
    id: order.id,
    orderNumber: order.orderNumber,
    state: order.state,
    createdAt: order.createdAt.toISOString(),
    paymentLabel,
    payBy: waiting && payment ? payment.deadlineAt.toISOString() : null,
    items: lines.map((line) => lineOf(line, mediaBaseUrl)),
    purchaser: { givenName: order.purchaserGivenName, familyName: order.purchaserFamilyName, phone: order.purchaserPhone, telephone: order.extraPhone },
    delivery: {
      recipientGivenName: destination.recipientGivenName,
      recipientFamilyName: destination.recipientFamilyName,
      recipientPhone: destination.recipientPhone,
      province: destination.deliveryProvince,
      city: destination.deliveryCity,
      postalCode: destination.deliveryPostalCode,
      addressText: destination.deliveryAddressText,
      correctedAt: correction ? correction.createdAt.toISOString() : null,
    },
    giftWrap: order.giftWrapSelected,
    tracking,
    summary: {
      merchandiseToman: order.merchandiseSubtotalToman,
      listToman: order.listSubtotalToman,
      promotionsToman: order.promotionSavingsToman,
      discount: order.discountCode ? { code: order.discountCode, toman: order.discountToman } : null,
      giftWrapToman: order.giftWrapSelected ? order.giftWrapFeeToman : null,
      deliveryToman: order.deliveryChargeToman,
      deliveryFree: order.freeDeliveryApplied,
      totalToman: order.payableTotalToman,
    },
    transactions,
    dates: STATUS_DATE_KEYS.flatMap((key) => (reached.has(key) ? [{ key, at: reached.get(key)!.toISOString() }] : [])),
    refundDetails: refund?.destination ? { kind: refund.destination.kind, addedAt: refund.destination.addedAt.toISOString() } : null,
    returnDetails: returnRequest ? { amountToman: returnRequest.amountToman, destination: returnRequest.destination ? { kind: returnRequest.destination.kind, addedAt: returnRequest.destination.addedAt.toISOString() } : null } : null,
    cancellationRequest: request ? { status: request.status, requestedAt: request.requestedAt.toISOString(), rejectionReason: request.rejectionReason, count: requests.count } : null,
    flags: {
      canContinue: derived.canContinue,
      canCancel: derived.canCancel,
      canRequestCancellation: (order.state === "paid" || order.state === "processing") && !requests.pending && requests.count < CANCELLATION_REQUEST_LIMIT,
      needsRefundDestination: order.state === "cancelled" && refund?.method === "bank_transfer" && refund.completedAt === null && !refund.hasDestination,
      canChangeRefundDestination: order.state === "cancelled" && refund?.method === "bank_transfer" && refund.completedAt === null && refund.hasDestination,
      needsReturnDestination: returnRequest !== undefined && returnRequest.destination === null,
      canChangeReturnDestination: returnRequest?.destination != null,
    },
  };
}
