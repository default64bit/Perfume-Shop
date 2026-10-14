export type OrderState =
  | 'pending_payment'
  | 'paid'
  | 'processing'
  | 'shipped'
  | 'delivered'
  | 'payment_failed'
  | 'cancelled'
  | 'refunded'

const ALLOWED: Record<OrderState, OrderState[]> = {
  pending_payment: ['paid', 'payment_failed', 'cancelled'],
  paid: ['processing', 'refunded'],
  processing: ['shipped', 'cancelled', 'refunded'],
  shipped: ['delivered', 'refunded'],
  delivered: ['refunded'],
  payment_failed: ['pending_payment', 'cancelled'],
  cancelled: [],
  refunded: [],
}

/**
 * Single server-side transition function for the order state machine.
 * Must never reserve, commit, or release stock.
 */
export function assertOrderTransition(from: OrderState, to: OrderState) {
  const next = ALLOWED[from] ?? []
  if (!next.includes(to)) {
    const error = new Error(`Invalid order transition ${from} → ${to}`) as Error & { statusCode: number }
    error.statusCode = 400
    throw error
  }
}

export async function transitionOrder(
  prisma: { order: { findUniqueOrThrow: Function, update: Function } },
  orderId: string,
  to: OrderState,
) {
  const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } })
  assertOrderTransition(order.state as OrderState, to)
  // No stock writes — inventory remains unlimited.
  return prisma.order.update({
    where: { id: orderId },
    data: { state: to },
  })
}
