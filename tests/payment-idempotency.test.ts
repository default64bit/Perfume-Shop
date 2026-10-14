import { beforeEach, describe, expect, it } from 'vitest'
import { getPaymentProvider, resetPaymentVerifyStoreForTests } from '../server/utils/payment-provider'

describe('payment idempotency', () => {
  beforeEach(() => {
    resetPaymentVerifyStoreForTests()
  })

  it('does not double-fulfill on duplicate verify', async () => {
    const provider = getPaymentProvider()
    const first = await provider.verifyPayment({ authority: 'A-1', amount: 1000, currencyUnit: 'TOMAN' })
    const second = await provider.verifyPayment({ authority: 'A-1', amount: 1000, currencyUnit: 'TOMAN' })
    expect(first.ok).toBe(true)
    expect(first.duplicate).toBe(false)
    expect(second.ok).toBe(true)
    expect(second.duplicate).toBe(true)
    expect(second.code).toBe(101)
  })
})
