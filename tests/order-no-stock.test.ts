import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

describe('orders never touch stock', () => {
  it('schema has no stock tables and perfume has isUnavailable only', () => {
    const schema = readFileSync(resolve('prisma/schema.prisma'), 'utf8')
    expect(schema).toContain('isUnavailable')
    expect(schema.toLowerCase()).not.toContain('quantityonhand')
    expect(schema.toLowerCase()).not.toContain('stockmovement')
    expect(schema).not.toMatch(/model\s+Stock\b/)
  })

  it('transition helper source does not mention stock writes', () => {
    const source = readFileSync(resolve('server/utils/order-state.ts'), 'utf8')
    expect(source).toContain('No stock writes')
    expect(source.toLowerCase()).not.toContain('decrement')
  })
})
