import { getPaymentProvider } from '../../../utils/payment-provider'

const verifiedAuthorities = new Map<string, { refId?: string }>()

export default defineEventHandler(async (event) => {
  const query = getQuery(event) as Record<string, string | undefined>
  const provider = getPaymentProvider()

  // Never trust Status=OK alone without verify — provider.handleCallback + in-memory idempotency
  const result = await provider.verifyPayment({
    authority: query.Authority || '',
    amount: Number(query.Amount || 0) || 0,
    currencyUnit: 'TOMAN',
  }).catch(async () => provider.handleCallback(query))

  if (!result.ok || !query.Authority) {
    return { ok: false }
  }

  if (verifiedAuthorities.has(query.Authority) || result.duplicate) {
    return { ok: true, duplicate: true, refId: verifiedAuthorities.get(query.Authority)?.refId }
  }

  // Zarinpal code 101 style duplicate is represented by result.duplicate
  verifiedAuthorities.set(query.Authority, { refId: result.refId })
  return { ok: true, duplicate: false, refId: result.refId }
})
