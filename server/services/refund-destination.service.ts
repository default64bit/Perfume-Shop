import { randomUUID } from "node:crypto";
import type { Db } from "../database/types";
import type { RefundDestinationAck, RefundDestinationBody } from "../../shared/schemas/refund-destination";
import * as repository from "../repositories/refunds.repository";
import * as transitions from "../repositories/order-transitions.repository";
import * as cases from "../repositories/reconciliation-cases.repository";
import { encryptField, type FieldKeys } from "../utils/field-encryption";
import { DomainError, refundDestinationNotNeeded } from "../utils/domain-errors";
import { recordNotificationEvent } from "./notification-events.service";

export interface RefundDestinationDeps {
  db: Db;
  userId: string;
  keys: FieldKeys;
}

/**
 * The shopper adds (or changes) the card or IBAN their bank-transfer refund goes to (refunds spec "Refund details
 * form"). Only while a bank refund is waiting and not yet recorded: otherwise `409 refund_destination_not_needed`;
 * another shopper's order is `404`. Each submission is a new write-once row holding the value and the holder's
 * name in one AES-256-GCM envelope bound to that row and its owner, and the refund points at the latest. The
 * first submission raises the admins' "details added" item. The answer names the kind and the time, never the value.
 */
export async function setRefundDestination({ db, userId, keys }: RefundDestinationDeps, orderId: string, body: RefundDestinationBody): Promise<RefundDestinationAck> {
  return db.transaction(async (tx) => {
    const order = await transitions.lockOrder(tx, orderId);
    if (!order || order.userId !== userId) throw new DomainError(404, "Not Found", "order_not_found");
    const refund = await repository.findRefund(tx, orderId);
    if (!refund || refund.method !== "bank_transfer" || refund.completedAt !== null) throw refundDestinationNotNeeded();

    const id = randomUUID();
    const envelope = encryptField(keys, JSON.stringify({ value: body.value, holderName: body.holderName }), { rowId: id, userId });
    const { createdAt } = await repository.insertDestination(tx, { id, userId, kind: body.kind, envelope });
    await repository.pointRefundAt(tx, refund.id, id);
    // The dedupe key names the refund, so only the first submission writes an item.
    if (!refund.destinationId) await recordNotificationEvent(tx, { kind: "attention", type: "refund.details_added", ids: { orderId, refundId: refund.id }, tokens: { orderNumber: (await repository.refundOrderFacts(tx, orderId))!.orderNumber } });
    return { kind: body.kind, addedAt: createdAt.toISOString() };
  });
}

/**
 * The shopper adds (or changes) the card or IBAN the shop returns their money to, after a reconciliation admin asked for
 * it (refunds spec "Reconciliation-only returns reuse the form"). The same write-once rows and envelope as a refund's
 * details; every open case of the order that asked for them points at the latest row, until the return is recorded.
 * Nothing asked, or already resolved: `409 refund_destination_not_needed`; another shopper's order is `404`. The first
 * submission for a case raises the admins' "details added" item for that case.
 */
export async function setReturnDestination({ db, userId, keys }: RefundDestinationDeps, orderId: string, body: RefundDestinationBody): Promise<RefundDestinationAck> {
  return db.transaction(async (tx) => {
    const order = await transitions.lockOrder(tx, orderId);
    if (!order || order.userId !== userId) throw new DomainError(404, "Not Found", "order_not_found");
    const asked = await cases.askedCasesOfOrder(tx, orderId);
    if (asked.length === 0) throw refundDestinationNotNeeded();

    const id = randomUUID();
    const envelope = encryptField(keys, JSON.stringify({ value: body.value, holderName: body.holderName }), { rowId: id, userId });
    const { createdAt } = await repository.insertDestination(tx, { id, userId, kind: body.kind, envelope });
    await cases.pointCasesAt(tx, asked.map((item) => item.id), id);
    const facts = (await repository.refundOrderFacts(tx, orderId))!;
    for (const item of asked) {
      // The key names the case, so only the first submission for it writes an item.
      if (!item.hasDestination) await recordNotificationEvent(tx, { kind: "attention", type: "refund.details_added", ids: { caseId: item.id }, tokens: { orderNumber: facts.orderNumber } });
    }
    return { kind: body.kind, addedAt: createdAt.toISOString() };
  });
}
