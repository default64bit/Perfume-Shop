import type { Db } from "../database/types";
import { attentionDedupeKey } from "../../shared/constants/notification-catalog";
import type {
  AdminOrderAllowedActions,
  AdminOrderCorrection,
  AdminOrderDestination,
  AdminOrderDetail,
  DeliveryCorrectionBody,
  OrderTrackingBody,
  OrderTransitionBody,
  TimelineEntry,
} from "../../shared/schemas/admin-order-detail";
import type { AdminOrderRefund } from "../../shared/schemas/admin-refunds";
import type { OrderRowFlag } from "../../shared/schemas/admin-orders";
import { trackingLink } from "../../shared/utils/shop-settings";
import * as detail from "../repositories/admin-order-detail.repository";
import * as transitions from "../repositories/order-transitions.repository";
import * as profile from "../repositories/profile-orders.repository";
import { DomainError, invalidTransition, validationFailed } from "../utils/domain-errors";
import { publicMediaUrl } from "../utils/media-url";
import { auditedTransaction, type AuditContext } from "./admin-audit.service";
import type { AdminActor } from "./authorization";
import { recordNotificationEvent, resolveAttention } from "./notification-events.service";
import { transitionOrder } from "./order-transitions.service";

export interface AdminOrderDeps {
  db: Db;
  mediaBaseUrl: string;
  now?: () => Date;
}

const forbidden = () => new DomainError(403, "Forbidden", "forbidden");
const notFound = () => new DomainError(404, "Not Found", "not_found");
const requireView = (actor: AdminActor) => {
  if (!actor.has("view-orders")) throw forbidden();
};
const requireFulfill = (actor: AdminActor) => {
  if (!actor.has("manage-order-fulfillment")) throw forbidden();
};

/** The only orders whose delivery details an admin may still correct. */
const CORRECTABLE = new Set(["paid", "processing"]);
const TRACKABLE = new Set(["shipped", "delivered"]);

function allowedActions(state: string, canFulfill: boolean, blocked: boolean): AdminOrderAllowedActions {
  return {
    startProcessing: canFulfill && state === "paid" && !blocked,
    markShipped: canFulfill && state === "processing" && !blocked,
    markDelivered: canFulfill && state === "shipped",
    editTracking: canFulfill && TRACKABLE.has(state),
    correctDelivery: canFulfill && CORRECTABLE.has(state),
  };
}

const destinationOf = (row: detail.Destination): AdminOrderDestination => ({
  recipientGivenName: row.recipientGivenName,
  recipientFamilyName: row.recipientFamilyName,
  recipientPhone: row.recipientPhone,
  province: row.deliveryProvince,
  city: row.deliveryCity,
  postalCode: row.deliveryPostalCode,
  addressText: row.deliveryAddressText,
});

/**
 * Everything the admin order page shows, plus the actions this admin may take now. Read-only: it writes nothing,
 * is not audited and runs no lazy expiry, so an overdue pending order is shown as overdue, not expired.
 */
export async function getAdminOrderDetail({ db, mediaBaseUrl, now = () => new Date() }: AdminOrderDeps, actor: AdminActor, orderId: string): Promise<AdminOrderDetail> {
  requireView(actor);
  const order = await detail.findOrder(db, orderId);
  if (!order) throw notFound();
  const [lines, corrections, requests, history, wallet, intent, reservation, cases, refund, trackingEdits, prefix] = await Promise.all([
    detail.linesOf(db, order.id),
    detail.correctionsOf(db, order.id),
    detail.requestsOf(db, order.id),
    detail.historyOf(db, order.id),
    detail.walletFactsOf(db, order.id),
    detail.intentOf(db, order.id),
    detail.reservationStatusOf(db, order.id),
    detail.casesOf(db, order.id),
    detail.refundOf(db, order.id),
    detail.trackingEditsOf(db, order.id),
    profile.trackingPrefix(db),
  ]);
  const actorIds = [
    ...corrections.map((c) => c.correctedBy),
    ...requests.flatMap((r) => [r.requestedBy, r.decidedBy]),
    ...history.map((h) => h.actorUserId),
    ...cases.map((c) => c.resolvedBy),
    ...trackingEdits.map((e) => e.actorUserId),
    refund?.completedBy ?? null,
  ].filter((id): id is string => Boolean(id));
  const names = await detail.namesOf(db, actorIds);
  const adminActor = (id: string | null): TimelineEntry["actor"] => ({ kind: "admin", name: id ? (names.get(id) ?? null) : null });

  const pending = requests.find((request) => request.status === "pending");
  // An admin never decides a request on an order they bought (super included).
  const ownOrder = order.userId === actor.userId;
  const activeDestination: detail.Destination = corrections[0] ?? order;
  const original: detail.Destination = order;

  const flags: OrderRowFlag[] = [];
  if (pending) flags.push("cancellation-requested");
  if (cases.some((c) => c.status === "open")) flags.push("payment-under-review");
  const refundPending = order.state === "cancelled" && order.paidAt !== null;
  if (refundPending) flags.push("refund-pending");
  if (refundPending && refund?.method === "bank_transfer" && refund.completedAt === null && !refund.hasDestination) flags.push("refund-details-needed");
  if (corrections.length > 0) flags.push("delivery-corrected");
  if (order.giftWrapSelected) flags.push("gift-wrap");

  const timeline: TimelineEntry[] = [];
  for (const row of history) {
    timeline.push({
      id: `state:${row.id}`,
      at: row.createdAt.toISOString(),
      kind: "state_changed",
      state: row.toState,
      reason: row.reason,
      actor: row.actorType === "system" ? { kind: "system", name: null } : row.actorType === "admin" ? adminActor(row.actorUserId) : { kind: "shopper", name: null },
    });
  }
  if (intent) {
    for (const attempt of intent.attempts) {
      if (attempt.redirectedAt) timeline.push({ id: `attempt:${attempt.id}:redirected`, at: attempt.redirectedAt.toISOString(), kind: "payment_redirected", actor: { kind: "shopper", name: null }, reference: attempt.providerReference });
      const outcome = attempt.status === "failed" ? "payment_failed" : attempt.status === "succeeded" ? "payment_succeeded" : attempt.status === "superseded" ? "payment_superseded" : null;
      if (outcome) {
        const at = attempt.verifiedAt ?? attempt.callbackReceivedAt ?? attempt.updatedAt;
        timeline.push({ id: `attempt:${attempt.id}:${outcome}`, at: at.toISOString(), kind: outcome, actor: { kind: "system", name: null }, reference: attempt.providerReference });
      }
    }
  }
  for (const request of requests) {
    timeline.push({ id: `request:${request.id}`, at: request.createdAt.toISOString(), kind: "cancellation_requested", actor: { kind: "shopper", name: null }, reason: request.reason });
    if (request.status !== "pending" && request.decidedAt) {
      timeline.push({
        id: `request:${request.id}:decided`,
        at: request.decidedAt.toISOString(),
        kind: request.status === "approved" ? "cancellation_approved" : "cancellation_rejected",
        actor: adminActor(request.decidedBy),
        reason: request.status === "rejected" ? request.rejectionReason : null,
      });
    }
  }
  for (const correction of corrections) {
    timeline.push({ id: `correction:${correction.id}`, at: correction.createdAt.toISOString(), kind: "delivery_corrected", actor: adminActor(correction.correctedBy), reason: correction.reason });
  }
  for (const edit of trackingEdits) {
    timeline.push({ id: `tracking:${edit.id}`, at: edit.at.toISOString(), kind: "tracking_updated", actor: adminActor(edit.actorUserId), trackingCode: edit.trackingCode });
  }
  if (refund?.detailsAddedAt) timeline.push({ id: "refund:details", at: refund.detailsAddedAt.toISOString(), kind: "refund_details_added", actor: { kind: "shopper", name: null } });
  if (refund?.completedAt) timeline.push({ id: "refund:recorded", at: refund.completedAt.toISOString(), kind: "refund_recorded", actor: adminActor(refund.completedBy), amountToman: refund.amountToman, reference: refund.externalReference });
  for (const reconciliation of cases) {
    timeline.push({ id: `case:${reconciliation.id}:opened`, at: reconciliation.openedAt.toISOString(), kind: "reconciliation_opened", actor: { kind: "system", name: null }, reason: reconciliation.reason });
    if (reconciliation.status === "resolved" && reconciliation.resolvedAt) {
      timeline.push({ id: `case:${reconciliation.id}:resolved`, at: reconciliation.resolvedAt.toISOString(), kind: "reconciliation_resolved", actor: adminActor(reconciliation.resolvedBy), reason: reconciliation.resolution });
    }
  }
  timeline.sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || b.id.localeCompare(a.id));

  const canFulfill = actor.has("manage-order-fulfillment");
  const mayRefund = actor.has("issue-refunds");
  const refundStatus: AdminOrderRefund["status"] = refund?.completedAt ? "completed" : refund?.method === "bank_transfer" ? (refund.hasDestination ? "details_added" : "awaiting_details") : "choose";
  const refundSection: AdminOrderRefund | null =
    refund || refundPending
      ? {
          status: refundStatus,
          method: refund?.method ?? null,
          amountToman: refund?.amountToman ?? order.payableTotalToman,
          canIssue: mayRefund && !ownOrder && refundStatus !== "completed",
          ownOrder: mayRefund && ownOrder,
          purchaserDisabled: order.purchaserDisabled,
          completedAt: refund?.completedAt?.toISOString() ?? null,
          chosenAt: refund?.approvedAt.toISOString() ?? null,
          destination: refund?.destinationKind && refund.detailsAddedAt ? { kind: refund.destinationKind, addedAt: refund.detailsAddedAt.toISOString() } : null,
          reference: refund?.externalReference ?? null,
          transferredOn: refund?.transferredOn ?? null,
          canReveal: actor.has("view-refund-destinations") && Boolean(refund?.hasDestination),
          canSwitchToWallet: mayRefund && !ownOrder && refundStatus === "awaiting_details",
          canRecordTransfer: mayRefund && !ownOrder && refundStatus === "details_added",
        }
      : null;
  const walletStatus = wallet.debited > 0 ? ({ status: "debited", amountToman: wallet.debited } as const) : wallet.hold ? ({ status: wallet.hold.status === "active" ? "held" : "released", amountToman: wallet.hold.amountToman } as const) : null;

  return {
    id: order.id,
    orderNumber: order.orderNumber,
    state: order.state,
    createdAt: order.createdAt.toISOString(),
    paidAt: order.paidAt?.toISOString() ?? null,
    flags,
    reconciliation: cases.map((c) => ({ id: c.id, reason: c.reason, status: c.status, expectedAmountToman: c.expectedAmountToman, openedAt: c.openedAt.toISOString(), resolution: c.resolution })),
    canOpenReconciliation: actor.has("view-payment-reconciliation"),
    giftWrap: { selected: order.giftWrapSelected, feeToman: order.giftWrapFeeToman },
    customer: {
      userId: order.userId,
      givenName: order.purchaserGivenName,
      familyName: order.purchaserFamilyName,
      phone: order.purchaserPhone,
      telephone: order.extraPhone,
      disabled: order.purchaserDisabled,
    },
    items: lines.map((line) => ({
      perfumeNameFa: line.perfumeNameFa,
      perfumeNameEn: line.perfumeNameEn,
      sizeMl: line.sizeMl,
      quantity: line.quantity,
      unitPriceToman: line.unitPriceToman,
      lineSubtotalToman: line.lineSubtotalToman,
      imageUrl: line.imageObjectKey ? publicMediaUrl(mediaBaseUrl, line.imageObjectKey) : null,
    })),
    delivery: {
      original: destinationOf(original),
      active: destinationOf(activeDestination),
      corrections: corrections.map(
        (correction): AdminOrderCorrection => ({ id: correction.id, at: correction.createdAt.toISOString(), byName: names.get(correction.correctedBy) ?? null, reason: correction.reason, destination: destinationOf(correction) }),
      ),
    },
    summary: {
      merchandiseToman: order.merchandiseSubtotalToman,
      discount: order.discountCode ? { code: order.discountCode, percentage: order.discountPercentage ?? 0, toman: order.discountToman } : null,
      giftWrapToman: order.giftWrapSelected ? order.giftWrapFeeToman : null,
      delivery: { chargeToman: order.deliveryChargeToman, free: order.freeDeliveryApplied, thresholdToman: order.freeDeliveryThresholdToman },
      totalToman: order.payableTotalToman,
    },
    payment: {
      wallet: walletStatus,
      bank: intent
        ? {
            amountToman: intent.amountToman,
            deadlineAt: intent.deadlineAt.toISOString(),
            deadlinePassed: order.state === "pending_payment" && intent.deadlineAt.getTime() <= now().getTime(),
            redirectsUsed: intent.redirectCount,
            redirectLimit: 3,
            attempts: intent.attempts.map((attempt) => ({ id: attempt.id, sequence: attempt.sequence, status: attempt.status, at: (attempt.redirectedAt ?? attempt.updatedAt).toISOString(), providerReference: attempt.providerReference })),
          }
        : null,
      discountReservation: reservation,
    },
    tracking: order.trackingCode && TRACKABLE.has(order.state) ? { code: order.trackingCode, url: trackingLink(prefix, order.trackingCode) } : null,
    cancellationRequest: pending ? { id: pending.id, reason: pending.reason, note: pending.note, requestedAt: pending.createdAt.toISOString() } : null,
    refund: refundSection,
    cancellationRequests: requests.map((request) => ({
      id: request.id,
      status: request.status,
      reason: request.reason,
      note: request.note,
      requestedAt: request.createdAt.toISOString(),
      decidedByName: request.decidedBy ? (names.get(request.decidedBy) ?? null) : null,
      decidedAt: request.decidedAt?.toISOString() ?? null,
      rejectionReason: request.rejectionReason,
    })),
    review: { canDecide: Boolean(pending) && actor.has("review-cancellation-requests") && !ownOrder, ownOrder: actor.has("review-cancellation-requests") && ownOrder },
    timeline,
    canFulfill,
    allowedActions: allowedActions(order.state, canFulfill, Boolean(pending)),
  };
}

const AUDIT_ACTION = { processing: "order.start_processing", shipped: "order.ship", delivered: "order.deliver" } as const;

/**
 * Start processing, Mark shipped or Mark delivered, always through the central transition. The page sends the
 * state it showed (`expectedState`); the order row is locked first, so of two admins pressing the same button the
 * second gets `409 invalid_transition` with the state now. The shipped and delivered SMS and the resolution of
 * the awaiting-processing item are written in this transaction, and a refusal leaves nothing behind.
 */
export async function transitionAdminOrder({ db }: AdminOrderDeps, actor: AdminActor, context: AuditContext, orderId: string, body: OrderTransitionBody): Promise<{ id: string; state: OrderTransitionBody["to"] }> {
  requireFulfill(actor);
  return auditedTransaction(db, context, async (tx) => {
    const locked = await transitions.lockOrder(tx, orderId);
    if (!locked) throw notFound();
    if (locked.state !== body.expectedState) throw invalidTransition({ state: locked.state });
    const moved = await transitionOrder(tx, { orderId, to: body.to, actor: { type: "admin", userId: actor.userId }, ...(context.correlationId ? { correlationId: context.correlationId } : {}) });

    const order = await detail.notificationOrder(tx, orderId);
    if (!order) throw notFound();
    const sms = { id: orderId, locale: order.locale, phone: order.phone };
    if (body.to === "processing") await resolveAttention(tx, attentionDedupeKey("order.awaiting_processing", { orderId }));
    if (body.to === "shipped") {
      if (body.trackingCode) await detail.setTrackingCode(tx, orderId, body.trackingCode);
      if (body.trackingCode) await recordNotificationEvent(tx, { kind: "sms", event: "order.shipped", subject: { orderId }, order: sms, values: { number: order.orderNumber, trackingCode: body.trackingCode } });
      else await recordNotificationEvent(tx, { kind: "sms", event: "order.shipped_untracked", subject: { orderId }, order: sms, values: { number: order.orderNumber } });
    }
    if (body.to === "delivered") await recordNotificationEvent(tx, { kind: "sms", event: "order.delivered", subject: { orderId }, order: sms, values: { number: order.orderNumber } });

    return {
      result: { id: orderId, state: body.to },
      audit: {
        action: AUDIT_ACTION[body.to],
        entityType: "order",
        entityId: orderId,
        changeSummary: { from: moved.from, to: moved.to, ...(body.to === "shipped" ? { trackingCode: body.trackingCode } : {}) },
      },
    };
  });
}

/**
 * Edits (or removes) the tracking code of a shipped or delivered order. Audited with the old and new code; it
 * sends no SMS, and an edit that changes nothing writes and audits nothing.
 */
export async function updateOrderTracking({ db }: AdminOrderDeps, actor: AdminActor, context: AuditContext, orderId: string, body: OrderTrackingBody): Promise<{ id: string; trackingCode: string | null }> {
  requireFulfill(actor);
  return auditedTransaction(db, context, async (tx) => {
    const locked = await transitions.lockOrder(tx, orderId);
    if (!locked) throw notFound();
    if (!TRACKABLE.has(locked.state)) throw invalidTransition({ state: locked.state });
    const current = await detail.trackingCodeOf(tx, orderId);
    if (current === body.trackingCode) return { result: { id: orderId, trackingCode: current }, audit: null };
    await detail.setTrackingCode(tx, orderId, body.trackingCode);
    return {
      result: { id: orderId, trackingCode: body.trackingCode },
      audit: { action: "order.update_tracking", entityType: "order", entityId: orderId, changeSummary: { old: current, new: body.trackingCode } },
    };
  });
}

const CORRECTION_FIELDS = ["recipientGivenName", "recipientFamilyName", "recipientPhone", "province", "city", "postalCode", "addressText"] as const;

/**
 * One pre-shipment correction of the delivery destination and recipient contact (paid or processing orders
 * only). It adds a row with the whole resulting destination and the internal reason, leaves the checkout
 * snapshot, the lines and the totals alone, and sends no SMS. The audit summary names the changed fields, never
 * the address itself.
 */
export async function correctOrderDelivery({ db }: AdminOrderDeps, actor: AdminActor, context: AuditContext, orderId: string, body: DeliveryCorrectionBody): Promise<{ id: string }> {
  requireFulfill(actor);
  return auditedTransaction(db, context, async (tx) => {
    const locked = await transitions.lockOrder(tx, orderId);
    if (!locked) throw notFound();
    if (!CORRECTABLE.has(locked.state)) throw invalidTransition({ state: locked.state });
    const before = await detail.activeDestination(tx, orderId);
    if (!before) throw notFound();
    const current = destinationOf(before);
    const changed = CORRECTION_FIELDS.filter((field) => current[field] !== body[field]);
    if (changed.length === 0) throw validationFailed({ form: ["unchanged"] });
    await detail.insertCorrection(tx, {
      orderId,
      correctedBy: actor.userId,
      reason: body.reason,
      recipientGivenName: body.recipientGivenName,
      recipientFamilyName: body.recipientFamilyName,
      recipientPhone: body.recipientPhone,
      deliveryProvince: body.province,
      deliveryCity: body.city,
      deliveryPostalCode: body.postalCode,
      deliveryAddressText: body.addressText,
    });
    return { result: { id: orderId }, audit: { action: "order.correct_delivery", entityType: "order", entityId: orderId, changeSummary: { fields: changed }, reason: body.reason } };
  });
}
