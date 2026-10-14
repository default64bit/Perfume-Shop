import { describe, expect, it } from 'vitest'
import { getPaymentProvider } from '../server/utils/payment-provider'

describe('payment provider', () => {
  it('treats non-OK callback as failure', async () => {
    const provider = getPaymentProvider()
    const result = await provider.handleCallback({ Status: 'NOK' })
    expect(result.ok).toBe(false)
  })

  it('accepts OK callback without card data', async () => {
    const provider = getPaymentProvider()
    const result = await provider.handleCallback({ Status: 'OK', Authority: 'A1' })
    expect(result.ok).toBe(true)
  })
})
