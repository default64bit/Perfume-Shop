import { describe, expect, it } from 'vitest'
import { applyDiscountCode, defineDiscountCode } from '../server/utils/discount'

describe('discount codes', () => {
  it('applies recognized codes', () => {
    defineDiscountCode('SAVE20', 20000)
    const result = applyDiscountCode('SAVE20', 100000)
    expect(result.recognized).toBe(true)
    expect(result.payable).toBe(80000)
  })

  it('ignores unrecognized codes', () => {
    const result = applyDiscountCode('NOPE', 100000)
    expect(result.recognized).toBe(false)
    expect(result.payable).toBe(100000)
  })
})
