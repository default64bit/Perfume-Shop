import { describe, expect, it } from 'vitest'
import { assertOrderTransition } from '../server/utils/order-state'

describe('order state machine', () => {
  it('allows pending_payment → paid', () => {
    expect(() => assertOrderTransition('pending_payment', 'paid')).not.toThrow()
  })

  it('rejects delivered → paid', () => {
    expect(() => assertOrderTransition('delivered', 'paid')).toThrow()
  })
})
