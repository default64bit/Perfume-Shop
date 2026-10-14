import { z } from 'zod'
import { defineDiscountCode } from '../../../utils/discount'

const bodySchema = z.object({
  code: z.string().min(2),
  reduction: z.number().int().positive(),
})

export default defineEventHandler(async (event) => {
  const session = await getUserSession(event).catch(() => null)
  const user = session?.user as { kind?: string, permissions?: string[] } | undefined
  if (!user || user.kind !== 'ADMIN') {
    throw createError({ statusCode: 404, statusMessage: 'Not Found' })
  }
  const can = user.permissions?.includes('discount.create') || user.permissions?.includes('*')
  if (!can) {
    throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
  }

  const body = bodySchema.parse(await readBody(event))
  defineDiscountCode(body.code, body.reduction)
  return { ok: true, code: body.code.toUpperCase(), reduction: body.reduction }
})
