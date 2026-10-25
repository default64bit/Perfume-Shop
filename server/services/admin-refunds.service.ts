import type { Db } from "../database/types";
import { attentionDedupeKey } from "../../shared/constants/notification-catalog";
import type { RefundBody, RefundResult } from "../../shared/schemas/admin-refunds";
import * as ledger from "../repositories/wallet-ledger.repository";
import * as repository from "../repositories/refunds.repository";
import * as transitions from "../repositories/order-transitions.repository";
import { DomainError, invalidTransition, ownOrder, refundAlreadyCompleted } from "../utils/domain-errors";
import { auditedTransaction, type AuditContext } from "./admin-audit.service";
import type { AdminActor } from "./authorization";
import { recordNotificationEvent, resolveAttention } from "./notification-events.service";
import { transitionOrder } from "./order-transitions.service";

export interface RefundDeps {
  db: Db;
  mediaBaseUrl?: string;
}

const notFound = () => new DomainError(404, "Not Found", "not_found");

const asResult = (orderId: string, state: RefundResult["state"], refund: repository.StoredRefund): RefundResult => ({
  orderId,
  state,
  refund: { id: refund.id, method: refund.method, amountToman: refund.amountToman, completed: refund.completedAt !== null },
});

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

    const wallet = await ledger.lockOrCreateWallet(tx, order.userId);
    const balanceAfter = wallet.postedBalanceToman + amount;
    const entry = await ledger.insertLedgerEntry(tx, { walletAccountId: wallet.id, type: "refund_credit", amountToman: amount, balanceAfterToman: balanceAfter, orderId, actorUserId: actor.userId, idempotencyKey: `refund:${orderId}` });
    if (!entry) throw refundAlreadyCompleted();
    await ledger.setPostedBalance(tx, wallet.id, balanceAfter);
    const refundId = await repository.insertWalletRefund(tx, { orderId, amountToman: amount, adminId: actor.userId, ledgerEntryId: entry.id });
    await transitionOrder(tx, { orderId, to: "refunded", actor: { type: "admin", userId: actor.userId }, reason: "Refund to wallet", ...(context.correlationId ? { correlationId: context.correlationId } : {}) });
    await recordNotificationEvent(tx, { kind: "sms", event: "order.refund_completed", subject: { refundId }, order: sms, values: { number: order.orderNumber, amount } });
    await resolveAttention(tx, attentionDedupeKey("refund.awaiting_completion", { orderId }));
    return {
      result: { orderId, state: "refunded", refund: { id: refundId, method: "wallet", amountToman: amount, completed: true } },
      audit: { action: "refund.wallet", entityType: "order", entityId: orderId, changeSummary: { amountToman: amount, refundId } },
    };
  });
}
