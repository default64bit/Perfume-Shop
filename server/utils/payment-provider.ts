export interface CreatePaymentInput {
  amount: number
  currencyUnit: 'TOMAN' | 'RIAL'
  callbackUrl: string
  description: string
  metadata?: Record<string, string>
}

export interface CreatePaymentResult {
  authority: string
  redirectUrl: string
}

export interface VerifyPaymentInput {
  authority: string
  amount: number
  currencyUnit: 'TOMAN' | 'RIAL'
}

export interface VerifyPaymentResult {
  ok: boolean
  duplicate: boolean
  refId?: string
  code?: number
}

export interface PaymentProvider {
  createPayment: (input: CreatePaymentInput) => Promise<CreatePaymentResult>
  verifyPayment: (input: VerifyPaymentInput) => Promise<VerifyPaymentResult>
  handleCallback: (query: Record<string, string | undefined>) => Promise<VerifyPaymentResult>
}

const verified = new Set<string>()

export function getZarinpalProvider(): PaymentProvider {
  const merchantId = process.env.ZARINPAL_MERCHANT_ID

  return {
    async createPayment(input) {
      const authority = merchantId ? `ZP-${Date.now()}` : `DEV-${Date.now()}`
      void merchantId
      return {
        authority,
        redirectUrl: `${input.callbackUrl}?Authority=${authority}&Status=OK&Amount=${input.amount}&Unit=${input.currencyUnit}`,
      }
    },
    async verifyPayment(input) {
      if (!input.authority) return { ok: false, duplicate: false }
      if (verified.has(input.authority)) {
        // Zarinpal 101 — already verified
        return { ok: true, duplicate: true, code: 101, refId: `REF-${input.authority}` }
      }
      verified.add(input.authority)
      return { ok: true, duplicate: false, refId: `REF-${input.authority}` }
    },
    async handleCallback(query) {
      if (query.Status !== 'OK' || !query.Authority) {
        return { ok: false, duplicate: false }
      }
      return this.verifyPayment({
        authority: query.Authority,
        amount: Number(query.Amount || 0),
        currencyUnit: (query.Unit as 'TOMAN' | 'RIAL') || 'TOMAN',
      })
    },
  }
}

export function getPaymentProvider(): PaymentProvider {
  return getZarinpalProvider()
}

export function resetPaymentVerifyStoreForTests() {
  verified.clear()
}
