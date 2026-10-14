const PAID_OR_LATER = new Set([
  'paid',
  'processing',
  'shipped',
  'delivered',
  'refunded',
])

export function isBuyerMarkEligible(orderStates: string[]) {
  return orderStates.some(state => PAID_OR_LATER.has(state))
}

export function computeBuyerMark(hasPaidOrLaterOrderForPerfume: boolean) {
  return hasPaidOrLaterOrderForPerfume
}
