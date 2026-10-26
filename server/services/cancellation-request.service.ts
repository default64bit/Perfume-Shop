import type { Db } from "../database/types";
import { CANCELLATION_REQUEST_LIMIT, type CancellationRequestBody } from "../../shared/schemas/cancellation-requests";
import * as repository from "../repositories/cancellation-requests.repository";
import * as transitions from "../repositories/order-transitions.repository";
import { cancellationNotAllowed, cancellationRequestLimit, cancellationRequestPending, DomainError } from "../utils/domain-errors";
import { recordNotificationEvent } from "./notification-events.service";

export interface RequestCancellationDeps {
  db: Db;
  userId: string;
}

const notFound = () => new DomainError(404, "Not Found", "order_not_found");

/**
 * The shopper asks to cancel their own `paid` or `processing` order (orders spec "Cancellation before shipment").
 * Under the order row lock: another shopper's order looks absent, any other state is `cancellation_not_allowed`,
 * one open request at a time, at most three in all (rejected ones count). The request changes no order state; it
 * only raises the reviewers' attention item. There is no withdraw.
 */
export async function requestOrderCancellation({ db, userId }: RequestCancellationDeps, orderId: string, body: CancellationRequestBody): Promise<{ id: string; status: "pending" }> {
  return db.transaction(async (tx) => {
    const order = await transitions.lockOrder(tx, orderId);
    if (!order || order.userId !== userId) throw notFound();
    if (order.state !== "paid" && order.state !== "processing") throw cancellationNotAllowed();
    if (await transitions.hasPendingCancellationRequest(tx, orderId)) throw cancellationRequestPending();
    if ((await repository.countRequests(tx, orderId)) >= CANCELLATION_REQUEST_LIMIT) throw cancellationRequestLimit();

    const id = await repository.insertRequest(tx, { orderId, requestedBy: userId, reason: body.reason, note: body.note });
    const details = await repository.decisionOrder(tx, orderId);
    await recordNotificationEvent(tx, { kind: "attention", type: "cancellation.requested", ids: { requestId: id, orderId }, tokens: { orderNumber: details!.orderNumber } });
    return { id, status: "pending" as const };
  });
}
