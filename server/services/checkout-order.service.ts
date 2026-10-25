import type { Db } from "../database/types";
import { CHECKOUT_ORDERS_PER_HOUR, CHECKOUT_OPEN_ORDER_LIMIT } from "../../shared/constants/payments";
import type { CheckoutOrderRequest, OrderCreatedResponse } from "../../shared/schemas/checkout-order";
import type { CheckoutQuoteRequest } from "../../shared/schemas/checkout-quote";
import * as repository from "../repositories/checkout-order.repository";
import { insertStateHistory } from "../repositories/order-transitions.repository";
import * as users from "../repositories/users.repository";
import * as ledger from "../repositories/wallet-ledger.repository";
import {
  bankPaymentUnavailable,
  cartLineUnavailable,
  orderOpenLimit,
  orderRateLimited,
  quoteExpired,
  quoteNotFound,
  quoteStale,
  validationFailed,
} from "../utils/domain-errors";
import { hashQuoteToken, newQuoteToken } from "../utils/quote-token";
import { evaluateCheckout, quoteCheckout, type Evaluation } from "./checkout-quote.service";
import { recordNotificationEvent } from "./notification-events.service";
import { transitionOrder } from "./order-transitions.service";

// Placing an order from a confirmed quote (checkout spec "Order creation"; orders spec). One transaction
// validates the token, recomputes everything under the wallet and discount locks, and creates the order
// with its snapshot. This slice settles only the orders the wallet pays in full: the wallet is debited,
// the discount redemption consumed, the order moved to `paid` and the paid SMS and admin attention item
// written, all committing together. Paying at the bank (hold, intent, redirect) is the gateway slice.

export interface PlaceOrderDeps {
  db: Db;
  userId: string;
  now?: () => Date;
  newToken?: () => string;
  correlationId?: string;
}

export interface PlacedOrder {
  /** A used token sent again: the order it created, nothing written. */
  replay: boolean;
  order: OrderCreatedResponse;
}

const HOUR_MS = 3_600_000;

type Outcome = { kind: "placed"; order: OrderCreatedResponse } | { kind: "replay"; order: OrderCreatedResponse } | { kind: "expired" } | { kind: "stale" };

async function createPaidOrder(tx: Parameters<Parameters<Db["transaction"]>[0]>[0], deps: PlaceOrderDeps, at: Date, quoteId: string, evaluation: Evaluation): Promise<OrderCreatedResponse> {
  const { quote, address, purchaser, recipient, discount } = evaluation;
  if (!address || !recipient || !purchaser.phone) throw new Error("A confirmed quote always has an address, a recipient and a phone");

  // The snapshot of each line: identity, both names, the primary image.
  const sources = new Map((await repository.lineSources(tx, [...new Set(quote.lines.map((line) => line.perfumeId))])).map((source) => [source.perfumeId, source]));
  const sizes = new Map((await repository.bottleSizeIds(tx, [...new Set(quote.lines.map((line) => line.sizeMl))])).map((size) => [size.sizeMl, size.id]));
  const unsnapshottable = quote.lines.filter((line) => !sources.has(line.perfumeId) || !sizes.has(line.sizeMl));
  if (unsnapshottable.length > 0) throw cartLineUnavailable(unsnapshottable.map((line) => ({ perfumeId: line.perfumeId, sizeMl: line.sizeMl, status: "archived" })));

  const order = await repository.insertOrder(tx, {
    userId: deps.userId,
    state: "pending_payment",
    checkoutLocale: evaluation.locale,
    purchaserGivenName: purchaser.givenName,
    purchaserFamilyName: purchaser.familyName,
    purchaserPhoneSnapshot: purchaser.phone,
    extraPhone: purchaser.telephone,
    deliveryProvince: address.province,
    deliveryCity: address.city,
    deliveryPostalCode: address.postalCode,
    deliveryAddressText: address.addressText,
    recipientPhone: recipient.phone,
    recipientGivenName: recipient.givenName,
    recipientFamilyName: recipient.familyName,
    merchandiseSubtotalToman: quote.merchandiseToman,
    discountCode: discount?.code ?? null,
    discountPercentage: discount?.percentage ?? null,
    discountQualifyingSubtotalToman: discount ? quote.merchandiseToman : null,
    discountToman: discount?.amountToman ?? 0,
    deliveryBaseFeeToman: quote.delivery.feeToman,
    freeDeliveryThresholdToman: quote.delivery.thresholdToman,
    qualifyingSubtotalToman: quote.merchandiseToman - (discount?.amountToman ?? 0),
    freeDeliveryApplied: quote.delivery.free,
    deliveryChargeToman: quote.delivery.chargeToman,
    giftWrapSelected: quote.giftWrap.selected,
    giftWrapFeeToman: quote.giftWrap.selected ? (quote.giftWrap.feeToman ?? 0) : 0,
    payableTotalToman: quote.payableTotalToman,
  });
  await repository.insertItems(
    tx,
    quote.lines.map((line) => {
      const source = sources.get(line.perfumeId)!;
      return {
        orderId: order.id,
        perfumeId: line.perfumeId,
        bottleSizeId: sizes.get(line.sizeMl)!,
        perfumeSlug: source.slug,
        perfumeNameFa: source.nameFa,
        perfumeNameEn: source.nameEn,
        sizeMl: line.sizeMl,
        unitPriceToman: line.unitPriceToman,
        quantity: line.quantity,
        lineSubtotalToman: line.lineSubtotalToman,
        imageMediaObjectId: source.imageMediaObjectId,
        imageObjectKey: source.imageObjectKey,
      };
    }),
  );
  await insertStateHistory(tx, { orderId: order.id, fromState: null, toState: "pending_payment", actorType: "user", actorUserId: deps.userId, reason: null, correlationId: deps.correlationId ?? null });
  await repository.markQuoteUsed(tx, quoteId, order.id);
  await users.fillNamesIfMissing(tx, deps.userId, { givenName: purchaser.givenName, familyName: purchaser.familyName });

  // The wallet pays everything: the code's redemption is consumed, the wallet debited under its row lock
  // (taken by the evaluation and held until commit), and the order moves to `paid`.
  if (discount) await repository.consumeDiscount(tx, discount.id, deps.userId, order.id);
  const wallet = (await ledger.lockWallet(tx, deps.userId))!;
  const balanceAfter = wallet.postedBalanceToman - quote.walletContributionToman;
  const debit = await ledger.insertLedgerEntry(tx, {
    walletAccountId: wallet.id,
    type: "order_debit",
    amountToman: -quote.walletContributionToman,
    balanceAfterToman: balanceAfter,
    orderId: order.id,
    idempotencyKey: `order:${order.id}`,
  });
  if (!debit) throw new Error("An order is debited once");
  await ledger.setPostedBalance(tx, wallet.id, balanceAfter);
  await transitionOrder(tx, { orderId: order.id, to: "paid", actor: { type: "system" }, reason: "wallet", correlationId: deps.correlationId, now: at });

  await recordNotificationEvent(tx, { kind: "sms", event: "order.paid", subject: { orderId: order.id }, order: { id: order.id, locale: evaluation.locale, phone: purchaser.phone }, values: { number: order.orderNumber, total: quote.payableTotalToman } });
  await recordNotificationEvent(tx, { kind: "attention", type: "order.awaiting_processing", ids: { orderId: order.id }, tokens: { orderNumber: order.orderNumber, amount: quote.payableTotalToman } });
  return { orderId: order.id, orderNumber: order.orderNumber, status: "paid" };
}

/**
 * Places the order the shopper confirmed. The token must be theirs, unexpired and unused; everything is
 * recomputed from current data under the wallet and code locks, and any difference from what was quoted
 * answers `409 quote_stale` (or `quote_expired`) with a fresh quote and creates nothing, so the page can
 * show the new numbers and wait for another press. A used token sent again by its owner answers with the
 * order it made. At most three pending orders and ten creations per rolling hour per shopper.
 */
export async function placeOrder(deps: PlaceOrderDeps, input: CheckoutOrderRequest): Promise<PlacedOrder> {
  const { token, ...quoteInput } = input;
  const at = (deps.now ?? (() => new Date()))();
  const tokenHash = hashQuoteToken(token);

  const outcome = await deps.db.transaction(async (tx): Promise<Outcome> => {
    await repository.lockUserOrders(tx, deps.userId);
    const quote = await repository.lockQuote(tx, tokenHash);
    // Another shopper's token looks like one that does not exist.
    if (!quote || quote.userId !== deps.userId) throw quoteNotFound();
    if (quote.orderId) {
      const summary = await repository.orderSummary(tx, quote.orderId);
      return { kind: "replay", order: { orderId: summary.id, orderNumber: summary.orderNumber, status: summary.state === "pending_payment" ? "pending_payment" : "paid" } };
    }

    if ((await repository.countPending(tx, deps.userId)) >= CHECKOUT_OPEN_ORDER_LIMIT) throw orderOpenLimit();
    const recent = await repository.creationTimesSince(tx, deps.userId, new Date(at.getTime() - HOUR_MS));
    if (recent.length >= CHECKOUT_ORDERS_PER_HOUR) {
      // Allowed again once the oldest creation counted leaves the window.
      const blocking = recent[CHECKOUT_ORDERS_PER_HOUR - 1]!;
      throw orderRateLimited(Math.max(1, Math.ceil((blocking.getTime() + HOUR_MS - at.getTime()) / 1000)));
    }

    if (at.getTime() >= quote.expiresAt.getTime()) return { kind: "expired" };
    const evaluation = await evaluateCheckout({ db: tx, userId: deps.userId, now: at, lock: true }, quoteInput satisfies CheckoutQuoteRequest);
    if (Object.keys(evaluation.quote.fieldErrors).length > 0) throw validationFailed(evaluation.quote.fieldErrors);
    if (evaluation.fingerprint !== quote.fingerprint) return { kind: "stale" };
    if (evaluation.quote.gatewayAmountToman > 0) throw bankPaymentUnavailable();
    return { kind: "placed", order: await createPaidOrder(tx, deps, at, quote.id, evaluation) };
  });

  if (outcome.kind === "placed" || outcome.kind === "replay") return { replay: outcome.kind === "replay", order: outcome.order };
  // The fresh quote is written after the rollback-free return, so it (and its token) persists.
  const fresh = await quoteCheckout({ db: deps.db, userId: deps.userId, now: () => at, newToken: deps.newToken ?? newQuoteToken }, quoteInput);
  throw outcome.kind === "expired" ? quoteExpired(fresh as unknown as Record<string, unknown>) : quoteStale(fresh as unknown as Record<string, unknown>);
}
