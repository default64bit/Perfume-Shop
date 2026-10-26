import type { Db, Tx } from "../database/types";
import { attentionDedupeKey } from "../../shared/constants/notification-catalog";
import type { RecordTransferBody, RefundBody, RefundResult, RevealedDestination } from "../../shared/schemas/admin-refunds";
import { tehranToday } from "../../shared/utils/tehran-time";
import * as ledger from "../repositories/wallet-ledger.repository";
import * as repository from "../repositories/refunds.repository";
import * as transitions from "../repositories/order-transitions.repository";
import { decryptField, FieldEncryptionError, type FieldKeys } from "../utils/field-encryption";
import { DomainError, invalidTransition, ownOrder, refundAlreadyCompleted, refundDestinationMissing, validationFailed } from "../utils/domain-errors";
import { auditedTransaction, type AuditContext } from "./admin-audit.service";
import type { AdminActor } from "./authorization";
import { recordNotificationEvent, resolveAttention } from "./notification-events.service";
import { transitionOrder } from "./order-transitions.service";

export interface RefundDeps {
  db: Db;
  mediaBaseUrl?: string;
  /** The destination encryption keys; only the reveal needs them. */
  keys?: FieldKeys;
}

const notFound = () => new DomainError(404, "Not Found", "not_found");

const asResult = (orderId: string, state: RefundResult["state"], refund: repository.StoredRefund): RefundResult => ({
  orderId,
  state,
  refund: { id: refund.id, method: refund.method, amountToman: refund.amountToman, completed: refund.completedAt !== null },
});

/** Credits the whole payable total to the purchaser's wallet under its row lock, once (`refund:<orderId>`); returns the ledger entry. */
async function creditWallet(tx: Tx, order: repository.RefundOrder, adminId: string): Promise<string> {
  const wallet = await ledger.lockOrCreateWallet(tx, order.userId);
  const balanceAfter = wallet.postedBalanceToman + order.payableTotalToman;
  const entry = await ledger.insertLedgerEntry(tx, { walletAccountId: wallet.id, type: "refund_credit", amountToman: order.payableTotalToman, balanceAfterToman: balanceAfter, orderId: order.id, actorUserId: adminId, idempotencyKey: `refund:${order.id}` });
  if (!entry) throw refundAlreadyCompleted();
  await ledger.setPostedBalance(tx, wallet.id, balanceAfter);
  return entry.id;
}

/**
 * The ordinary full refund of a cancelled, paid order (refunds spec): the admin chooses exactly one method for the
 * whole payable total. Under the order row lock:
 * - **wallet** credits the shopper's wallet once (ledger key `refund:<orderId>`, taken under the wallet row lock),
 *   writes the completed refund row, moves the order to `refunded`, queues the refund-completed SMS, resolves the
 *   "refund awaiting completion" item and audits. A repeat answers the same result and posts nothing.
 * - **bank transfer** writes the refund row without a destination and asks the shopper for their details by SMS;
 *   the order stays `cancelled` and the admin's item stays open until the transfer is recorded.
 * Another admin must refund an order the actor bought (`own_order`, super included); a disabled purchaser may still
 * be refunded to the wallet. Every other state, shipped and unpaid cancelled included, is `409 invalid_transition`.
 */
export async function refundOrder({ db }: RefundDeps, actor: AdminActor, context: AuditContext, orderId: string, body: RefundBody): Promise<RefundResult> {
  if (!actor.has("issue-refunds")) throw new DomainError(403, "Forbidden", "forbidden");
  return auditedTransaction<RefundResult>(db, context, async (tx) => {
    const locked = await transitions.lockOrder(tx, orderId);
    if (!locked) throw notFound();
    if (locked.userId === actor.userId) throw ownOrder();
    const existing = await repository.findRefund(tx, orderId);

    if (existing) {
      // A repeat of the choice already made answers the same result and writes nothing.
      if (existing.method === body.method) return { result: asResult(orderId, locked.state, existing), audit: null };
      // The other method: a finished refund cannot be redone; a bank transfer is changed by its own action, not here.
      if (existing.completedAt !== null) throw refundAlreadyCompleted();
      throw invalidTransition({ state: locked.state });
    }

    const order = (await repository.refundOrderFacts(tx, orderId))!;
    // Refund pending is derived: cancelled with a verified payment. Anything else has no refund to make.
    if (order.state !== "cancelled" || order.paidAt === null || body.expectedState !== order.state) throw invalidTransition({ state: order.state });
    const sms = { id: orderId, locale: order.locale, phone: order.phone };
    const amount = order.payableTotalToman;

    if (body.method === "bank_transfer") {
      const refundId = await repository.insertBankRefund(tx, { orderId, amountToman: amount, adminId: actor.userId });
      await recordNotificationEvent(tx, { kind: "sms", event: "order.refund_details_needed", subject: { refundId }, order: sms, values: { number: order.orderNumber } });
      return {
        result: { orderId, state: order.state, refund: { id: refundId, method: "bank_transfer", amountToman: amount, completed: false } },
        audit: { action: "refund.choose_bank_transfer", entityType: "order", entityId: orderId, changeSummary: { amountToman: amount, refundId } },
      };
    }

    const ledgerEntryId = await creditWallet(tx, order, actor.userId);
    const refundId = await repository.insertWalletRefund(tx, { orderId, amountToman: amount, adminId: actor.userId, ledgerEntryId });
    await transitionOrder(tx, { orderId, to: "refunded", actor: { type: "admin", userId: actor.userId }, reason: "Refund to wallet", ...(context.correlationId ? { correlationId: context.correlationId } : {}) });
    await recordNotificationEvent(tx, { kind: "sms", event: "order.refund_completed", subject: { refundId }, order: sms, values: { number: order.orderNumber, amount } });
    await resolveAttention(tx, attentionDedupeKey("refund.awaiting_completion", { orderId }));
    return {
      result: { orderId, state: "refunded", refund: { id: refundId, method: "wallet", amountToman: amount, completed: true } },
      audit: { action: "refund.wallet", entityType: "order", entityId: orderId, changeSummary: { amountToman: amount, refundId } },
    };
  });
}

const unreadable = () => new DomainError(500, "Internal Server Error", "refund_destination_unreadable");

/**
 * The audited reveal (refunds spec "Encryption and reveal"): decrypts the shopper's latest destination for an admin
 * holding `view-refund-destinations`. Every successful call writes `refund_destination.reveal` (who, which order
 * and row, when; never the value) in the same transaction as the read, so there is no unaudited reveal; a value
 * that cannot be decrypted is `500 refund_destination_unreadable`: no `success` event is written, and the API error handler records one `failed` event (`reasonCode = unreadable`, no value). The caller must not cache the answer.
 */
export async function revealRefundDestination({ db, keys }: RefundDeps, actor: AdminActor, context: AuditContext, orderId: string): Promise<RevealedDestination> {
  if (!actor.has("view-refund-destinations")) throw new DomainError(403, "Forbidden", "forbidden");
  if (!keys) throw unreadable();
  return auditedTransaction<RevealedDestination>(db, context, async (tx) => {
    const order = await repository.refundOrderFacts(tx, orderId);
    if (!order) throw notFound();
    const refund = await repository.findRefund(tx, orderId);
    if (!refund?.destinationId) throw refundDestinationMissing();
    const destination = await repository.findDestination(tx, refund.destinationId);
    if (!destination) throw refundDestinationMissing();
    let payload: { value?: unknown; holderName?: unknown };
    try {
      payload = JSON.parse(decryptField(keys, destination.envelope, { rowId: destination.id, userId: destination.userId })) as typeof payload;
    } catch (error) {
      if (error instanceof FieldEncryptionError || error instanceof SyntaxError) throw unreadable();
      throw error;
    }
    if (typeof payload.value !== "string" || typeof payload.holderName !== "string") throw unreadable();
    return {
      result: { kind: destination.kind, value: payload.value, holderName: payload.holderName },
      audit: { action: "refund_destination.reveal", entityType: "refund_destination", entityId: destination.id, changeSummary: { orderId } },
    };
  });
}

/**
 * Records the bank transfer the admin made outside the app (refunds spec "Bank transfer"): a bank reference and a
 * transfer day that is not in the future and not before the method was chosen (Tehran days). Needs the shopper's
 * details (`409 refund_destination_missing`); a finished refund is `409 refund_already_completed`. One transaction
 * completes the row, refunds the order, queues the refund-completed SMS, resolves the items and audits without the
 * destination. The amount is the payable total, never an input.
 */
export async function recordRefundTransfer({ db }: RefundDeps, actor: AdminActor, context: AuditContext, orderId: string, body: RecordTransferBody): Promise<RefundResult> {
  if (!actor.has("issue-refunds")) throw new DomainError(403, "Forbidden", "forbidden");
  return auditedTransaction<RefundResult>(db, context, async (tx) => {
    const locked = await transitions.lockOrder(tx, orderId);
    if (!locked) throw notFound();
    if (locked.userId === actor.userId) throw ownOrder();
    const refund = await repository.findRefund(tx, orderId);
    if (!refund) throw invalidTransition({ state: locked.state });
    if (refund.completedAt !== null) throw refundAlreadyCompleted();
    if (refund.method !== "bank_transfer") throw invalidTransition({ state: locked.state });
    if (!refund.destinationId) throw refundDestinationMissing();
    if (locked.state !== "cancelled") throw invalidTransition({ state: locked.state });
    if (body.transferredOn > tehranToday()) throw validationFailed({ transferredOn: ["in_future"] });
    if (body.transferredOn < tehranToday(refund.approvedAt)) throw validationFailed({ transferredOn: ["before_choice"] });

    const order = (await repository.refundOrderFacts(tx, orderId))!;
    await repository.completeBankRefund(tx, { refundId: refund.id, adminId: actor.userId, externalReference: body.externalReference, transferredOn: body.transferredOn });
    await transitionOrder(tx, { orderId, to: "refunded", actor: { type: "admin", userId: actor.userId }, reason: "Bank transfer recorded", ...(context.correlationId ? { correlationId: context.correlationId } : {}) });
    await recordNotificationEvent(tx, { kind: "sms", event: "order.refund_completed", subject: { refundId: refund.id }, order: { id: orderId, locale: order.locale, phone: order.phone }, values: { number: order.orderNumber, amount: order.payableTotalToman } });
    await resolveAttention(tx, attentionDedupeKey("refund.awaiting_completion", { orderId }));
    await resolveAttention(tx, attentionDedupeKey("refund.details_added", { orderId, refundId: refund.id }));
    return {
      result: { orderId, state: "refunded", refund: { id: refund.id, method: "bank_transfer", amountToman: refund.amountToman, completed: true } },
      audit: { action: "refund.record_transfer", entityType: "order", entityId: orderId, changeSummary: { refundId: refund.id, amountToman: refund.amountToman, reference: body.externalReference, transferredOn: body.transferredOn } },
    };
  });
}

/**
 * Turns a bank refund into a wallet refund on the same row while the shopper has supplied no details (refunds spec
 * "Bank transfer"): the same credit, order transition, SMS, resolution and audit as a wallet refund, audited as
 * `refund.switch_to_wallet`. Once details exist the method is locked.
 */
export async function switchRefundToWallet({ db }: RefundDeps, actor: AdminActor, context: AuditContext, orderId: string): Promise<RefundResult> {
  if (!actor.has("issue-refunds")) throw new DomainError(403, "Forbidden", "forbidden");
  return auditedTransaction<RefundResult>(db, context, async (tx) => {
    const locked = await transitions.lockOrder(tx, orderId);
    if (!locked) throw notFound();
    if (locked.userId === actor.userId) throw ownOrder();
    const refund = await repository.findRefund(tx, orderId);
    if (!refund) throw invalidTransition({ state: locked.state });
    if (refund.completedAt !== null) throw refundAlreadyCompleted();
    if (refund.destinationId || locked.state !== "cancelled") throw invalidTransition({ state: locked.state });

    const order = (await repository.refundOrderFacts(tx, orderId))!;
    const ledgerEntryId = await creditWallet(tx, order, actor.userId);
    await repository.convertToWallet(tx, { refundId: refund.id, adminId: actor.userId, ledgerEntryId });
    await transitionOrder(tx, { orderId, to: "refunded", actor: { type: "admin", userId: actor.userId }, reason: "Refund switched to wallet", ...(context.correlationId ? { correlationId: context.correlationId } : {}) });
    await recordNotificationEvent(tx, { kind: "sms", event: "order.refund_completed", subject: { refundId: refund.id }, order: { id: orderId, locale: order.locale, phone: order.phone }, values: { number: order.orderNumber, amount: order.payableTotalToman } });
    await resolveAttention(tx, attentionDedupeKey("refund.awaiting_completion", { orderId }));
    return {
      result: { orderId, state: "refunded", refund: { id: refund.id, method: "wallet", amountToman: refund.amountToman, completed: true } },
      audit: { action: "refund.switch_to_wallet", entityType: "order", entityId: orderId, changeSummary: { amountToman: refund.amountToman, refundId: refund.id } },
    };
  });
}
