import { describe, expect, it } from 'vitest'
import { getPerfumeBySlug, setPerfumeUnavailable } from '../server/utils/catalog'

describe('unavailable perfume', () => {
  it('toggles unavailable without stock fields', () => {
    const before = getPerfumeBySlug('memory-01')!
    expect(before.unavailable).toBe(false)
    const updated = setPerfumeUnavailable(before.id, true)!
    expect(updated.unavailable).toBe(true)
    expect((updated as { stock?: number }).stock).toBeUndefined()
    setPerfumeUnavailable(before.id, false)
  })
})
