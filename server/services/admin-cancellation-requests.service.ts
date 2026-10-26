import type { Db } from "../database/types";
import { attentionDedupeKey } from "../../shared/constants/notification-catalog";
import { ADMIN_PAGE_SIZE, pageOffset } from "../../shared/schemas/admin-list";
import type { AdminCancellationList, AdminCancellationListItem, AdminCancellationListQuery, RejectBody } from "../../shared/schemas/cancellation-requests";
import { parseOrderNumberQuery } from "../../shared/utils/order-list-url";
import { normalizeDigits, normalizeIranianMobile } from "../../shared/utils/phone";
import * as detail from "../repositories/admin-order-detail.repository";
import * as repository from "../repositories/cancellation-requests.repository";
import * as transitions from "../repositories/order-transitions.repository";
import { DomainError, invalidTransition, ownOrder, requestAlreadyDecided } from "../utils/domain-errors";
import { auditedTransaction, type AuditContext } from "./admin-audit.service";
import type { AdminActor } from "./authorization";
import { recordNotificationEvent, resolveAttention } from "./notification-events.service";
import { transitionOrder } from "./order-transitions.service";

export interface CancellationDeps {
  db: Db;
  mediaBaseUrl?: string;
}

const notFound = () => new DomainError(404, "Not Found", "not_found");
const requireReviewer = (actor: AdminActor) => {
  if (!actor.has("review-cancellation-requests")) throw new DomainError(403, "Forbidden", "forbidden");
};

/**
 * The queue search: an Iranian mobile is an exact match on the purchaser phone snapshot, all-digit text (any
 * script) an exact order number; nothing else is searched.
 */
export function classifyQueueSearch(q: string | undefined): Pick<repository.QueueFilter, "phoneE164" | "orderNumber"> {
  if (!q) return {};
  const phoneE164 = normalizeIranianMobile(q);
  if (phoneE164) return { phoneE164 };
  if (/^\d+$/.test(normalizeDigits(q.trim()))) return { orderNumber: parseOrderNumberQuery(q) ?? -1 };
  // Text that is neither: nothing can match it.
  return { orderNumber: -1 };
}

const toItem = (row: repository.QueueRow): AdminCancellationListItem => ({
  id: row.id,
  requestedAt: row.requestedAt.toISOString(),
  orderId: row.orderId,
  orderNumber: row.orderNumber,
  purchaserName: `${row.purchaserGivenName} ${row.purchaserFamilyName}`.trim(),
  purchaserPhone: row.purchaserPhone,
  orderState: row.orderState,
  payableTotalToman: row.payableTotalToman,
  reason: row.reason,
  note: row.note,
  status: row.status,
  decidedByName: row.decidedByName,
  decidedAt: row.decidedAt?.toISOString() ?? null,
  rejectionReason: row.rejectionReason,
});

/** One page of a tab, 20 rows, with the real Pending count. Read-only and unaudited. */
export async function listCancellationRequests({ db }: CancellationDeps, query: AdminCancellationListQuery): Promise<AdminCancellationList> {
  const [{ rows, total }, pendingCount] = await Promise.all([
    repository.listQueue(db, { tab: query.tab, ...classifyQueueSearch(query.q) }, { offset: pageOffset(query.page), limit: ADMIN_PAGE_SIZE }),
    repository.countPending(db),
  ]);
  return { items: rows.map(toItem), total, page: query.page, pageSize: ADMIN_PAGE_SIZE, pendingCount };
}

export interface DecisionResult {
  id: string;
  orderId: string;
  status: "approved" | "rejected";
}

type Decision = { kind: "approve" } | { kind: "reject"; reason: string };

/**
 * Approve or reject one request in one transaction (admin-cancellation-requests spec "Approve", "Reject",
 * "Concurrency"). The order row is locked first, then the request row. A reviewer never decides a request on
 * an order they bought (`403 own_order`, super included). A request that is no longer pending answers `409
 * request_already_decided` with the first decision; an order that left `paid`/`processing` answers `409
 * invalid_transition`. Approval cancels the order through the central transition and creates no refund row.
 */
async function decide({ db }: CancellationDeps, actor: AdminActor, context: AuditContext, requestId: string, decision: Decision): Promise<DecisionResult> {
  requireReviewer(actor);
  const orderId = await repository.orderIdOfRequest(db, requestId);
  if (!orderId) throw notFound();
  return auditedTransaction<DecisionResult>(db, context, async (tx) => {
    const order = await transitions.lockOrder(tx, orderId);
    if (!order) throw notFound();
    if (order.userId === actor.userId) throw ownOrder();
    const request = await repository.lockRequest(tx, requestId);
    if (!request) throw notFound();
    if (request.status !== "pending") {
      const names = await detail.namesOf(tx, request.decidedBy ? [request.decidedBy] : []);
      throw requestAlreadyDecided({ status: request.status, decidedByName: request.decidedBy ? (names.get(request.decidedBy) ?? null) : null });
    }
    if (order.state !== "paid" && order.state !== "processing") throw invalidTransition({ state: order.state });

    const info = (await repository.decisionOrder(tx, orderId))!;
    const sms = { id: orderId, locale: info.locale, phone: info.phone };
    const requested = attentionDedupeKey("cancellation.requested", { requestId, orderId });

    if (decision.kind === "approve") {
      await repository.markDecided(tx, requestId, { status: "approved", decidedBy: actor.userId });
      const moved = await transitionOrder(tx, {
        orderId,
        to: "cancelled",
        actor: { type: "admin", userId: actor.userId },
        reason: "Cancellation request approved",
        cancellationRequestId: requestId,
        ...(context.correlationId ? { correlationId: context.correlationId } : {}),
      });
      await recordNotificationEvent(tx, { kind: "sms", event: "order.cancellation_approved", subject: { requestId }, order: sms, values: { number: info.orderNumber } });
      await resolveAttention(tx, requested);
      await recordNotificationEvent(tx, { kind: "attention", type: "refund.awaiting_completion", ids: { orderId }, tokens: { orderNumber: info.orderNumber, amount: info.payableTotalToman } });
      return {
        result: { id: requestId, orderId, status: "approved" as const },
        audit: { action: "cancellation_request.approve", entityType: "cancellation_request", entityId: requestId, changeSummary: { orderId, from: moved.from, to: moved.to } },
      };
    }

    await repository.markDecided(tx, requestId, { status: "rejected", decidedBy: actor.userId, rejectionReason: decision.reason });
    // The reason is for the shopper's screen only: the SMS carries the number and nothing else.
    await recordNotificationEvent(tx, { kind: "sms", event: "order.cancellation_rejected", subject: { requestId }, order: sms, values: { number: info.orderNumber } });
    await resolveAttention(tx, requested);
    return {
      result: { id: requestId, orderId, status: "rejected" as const },
      audit: { action: "cancellation_request.reject", entityType: "cancellation_request", entityId: requestId, changeSummary: { orderId }, reason: decision.reason },
    };
  });
}

export const approveCancellationRequest = (deps: CancellationDeps, actor: AdminActor, context: AuditContext, requestId: string) => decide(deps, actor, context, requestId, { kind: "approve" });
export const rejectCancellationRequest = (deps: CancellationDeps, actor: AdminActor, context: AuditContext, requestId: string, body: RejectBody) =>
  decide(deps, actor, context, requestId, { kind: "reject", reason: body.reason });
