import { z } from 'zod'
import { getReviewStore } from '../../../../../utils/reviews-store'

const bodySchema = z.object({
  action: z.enum(['verify', 'reject']),
})

export default defineEventHandler(async (event) => {
  const session = await getUserSession(event).catch(() => null)
  const user = session?.user as { kind?: string, permissions?: string[] } | undefined
  if (!user || user.kind !== 'ADMIN') {
    throw createError({ statusCode: 404, statusMessage: 'Not Found' })
  }
  const can = user.permissions?.includes('verify-review') || user.permissions?.includes('*')
  if (!can) {
    throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
  }

  const id = getRouterParam(event, 'id')
  const body = bodySchema.parse(await readBody(event))
  const review = getReviewStore().find(r => r.id === id)
  if (!review || review.status !== 'pending') {
    throw createError({ statusCode: 404, statusMessage: 'Review not found' })
  }
  review.status = body.action === 'verify' ? 'verified' : 'rejected'
  return { ok: true, status: review.status }
})
