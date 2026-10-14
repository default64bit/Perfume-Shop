import { beforeEach, describe, expect, it } from 'vitest'
import { getOtpStoreForTests, requestOtp, verifyOtp } from '../server/utils/otp'

describe('otp', () => {
  beforeEach(() => {
    getOtpStoreForTests().clear()
  })

  it('accepts correct code within limit', () => {
    const sent = requestOtp('09120000000', true)
    expect(sent.ok).toBe(true)
    const code = sent.code!
    expect(verifyOtp('09120000000', code).ok).toBe(true)
  })

  it('locks after ten wrong attempts', () => {
    const sent = requestOtp('09120000001', true)
    expect(sent.ok).toBe(true)
    for (let i = 0; i < 9; i++) {
      expect(verifyOtp('09120000001', '000000').reason).toBe('wrong')
    }
    expect(verifyOtp('09120000001', '000000').reason).toBe('too_many')
  })

  it('enforces 30 second resend interval', () => {
    expect(requestOtp('09120000002', true).ok).toBe(true)
    const again = requestOtp('09120000002', true)
    expect(again.ok).toBe(false)
    if (!again.ok) expect(again.reason).toBe('too_soon')
  })
})
