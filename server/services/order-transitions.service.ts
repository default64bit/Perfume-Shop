import type { Tx } from "../database/types";
import * as repository from "../repositories/order-transitions.repository";
import type { OrderState } from "../../shared/constants/database-enums";
import { cancellationPending, DomainError, invalidTransition } from "../utils/domain-errors";

// The one writer of `orders.state` (docs/architecture/order-payment-state-machines.md, "Allowed order
// transitions"). Services that settle, expire, cancel, fulfil or refund an order call it inside their own
// transaction, together with the money, discount and notification writes the transition needs, so state,
// history and those side effects commit or roll back as one.

export type OrderActor = { type: "system" } | { type: "user"; userId: string } | { type: "admin"; userId: string };

export interface OrderTransitionInput {
  orderId: string;
  to: OrderState;
  actor: OrderActor;
  reason?: string;
  correlationId?: string;
  /** The request an admin is approving; required for `paid`/`processing` -> `cancelled`, which has no other path. */
  cancellationRequestId?: string;
  /** When the payment was verified, for the transition into `paid`; defaults to now. */
  now?: Date;
}

export interface OrderTransitionResult {
  orderId: string;
  from: OrderState;
  to: OrderState;
}

type ActorType = OrderActor["type"];

// Exactly the transitions in the state-machine table, each with the only actor kind that may make it.
// `paid -> shipped` is absent on purpose, and so is any admin cancel that is not an approved request.
const TRANSITIONS: Record<string, ActorType> = {
  "pending_payment>paid": "system",
  "pending_payment>expired": "system",
  "pending_payment>cancelled": "user",
  "paid>processing": "admin",
  "paid>cancelled": "admin",
  "processing>shipped": "admin",
  "processing>cancelled": "admin",
  "shipped>delivered": "admin",
  "cancelled>refunded": "admin",
};

const NEEDS_APPROVED_REQUEST = new Set(["paid>cancelled", "processing>cancelled"]);
/** A pending cancellation request blocks these two fulfilment steps (it does not block approving the request). */
const BLOCKED_BY_PENDING_REQUEST = new Set(["paid>processing", "processing>shipped"]);

/**
 * Moves an order to `to` and appends the history row with the actor and reason. Must run inside the
 * caller's transaction: it locks the order row first, so of two racing transitions the second sees the
 * new state and fails `409 invalid_transition` carrying that state. Refusals leave nothing behind.
 */
export async function transitionOrder(tx: Tx, input: OrderTransitionInput): Promise<OrderTransitionResult> {
  const order = await repository.lockOrder(tx, input.orderId);
  if (!order) throw new DomainError(404, "Not Found", "not_found");
  // A shopper only ever reaches their own orders; anyone else's looks like it does not exist.
  if (input.actor.type === "user" && input.actor.userId !== order.userId) throw new DomainError(404, "Not Found", "not_found");

  const key = `${order.state}>${input.to}`;
  if (TRANSITIONS[key] !== input.actor.type) throw invalidTransition({ state: order.state });
  if (NEEDS_APPROVED_REQUEST.has(key)) {
    const actionable = input.cancellationRequestId && (await repository.isActionableCancellationRequest(tx, order.id, input.cancellationRequestId));
    if (!actionable) throw invalidTransition({ state: order.state });
  }
  if (BLOCKED_BY_PENDING_REQUEST.has(key) && (await repository.hasPendingCancellationRequest(tx, order.id))) throw cancellationPending();

  await repository.writeOrderState(tx, order.id, input.to, input.to === "paid" ? (input.now ?? new Date()) : undefined);
  await repository.insertStateHistory(tx, {
    orderId: order.id,
    fromState: order.state,
    toState: input.to,
    actorType: input.actor.type,
    actorUserId: input.actor.type === "system" ? null : input.actor.userId,
    reason: input.reason ?? null,
    correlationId: input.correlationId ?? null,
  });
  return { orderId: order.id, from: order.state, to: input.to };
}
