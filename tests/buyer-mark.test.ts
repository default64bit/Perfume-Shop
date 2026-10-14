import { describe, expect, it } from 'vitest'
import { computeBuyerMark, isBuyerMarkEligible } from '../server/utils/buyer-mark'

describe('buyer mark', () => {
  it('is eligible for paid-or-later states', () => {
    expect(isBuyerMarkEligible(['pending_payment'])).toBe(false)
    expect(isBuyerMarkEligible(['paid'])).toBe(true)
    expect(isBuyerMarkEligible(['delivered'])).toBe(true)
  })

  it('maps boolean helper', () => {
    expect(computeBuyerMark(true)).toBe(true)
    expect(computeBuyerMark(false)).toBe(false)
  })
})
