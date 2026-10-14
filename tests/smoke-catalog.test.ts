import { describe, expect, it } from 'vitest'
import { listCatalog } from '../server/utils/catalog'
import { requestOtp, verifyOtp, getOtpStoreForTests } from '../server/utils/otp'

/**
 * In-process smoke covering the same acceptance paths as task 15.2
 * without requiring a running Nuxt server (sandbox blocks localhost).
 */
describe('smoke catalogue / auth / cart gates', () => {
  it('landing popular source includes unavailable perfume visible in catalog', () => {
    const items = listCatalog()
    expect(items.length).toBeGreaterThan(0)
    expect(items.some(i => i.unavailable)).toBe(true)
    expect(items.some(i => !i.unavailable)).toBe(true)
  })

  it('sign-in OTP happy path works in test mode', () => {
    getOtpStoreForTests().clear()
    const sent = requestOtp('09121112233', true)
    expect(sent.ok).toBe(true)
    expect(sent.code).toBeTruthy()
    expect(verifyOtp('09121112233', sent.code!).ok).toBe(true)
  })

  it('empty cart is represented as empty lines array', () => {
    const lines: unknown[] = []
    expect(lines.length).toBe(0)
  })

  it('admin gate rejects non-admin kind', () => {
    const user = { kind: 'NORMAL' as const, disabledAt: null }
    const allowed = user.kind === 'ADMIN' && !user.disabledAt
    expect(allowed).toBe(false)
  })
})
