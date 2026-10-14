import { z } from 'zod'
import { getReviewStore } from '../../../utils/reviews-store'

const bodySchema = z.object({
  perfumeSlug: z.string().min(1),
  ranking: z.number().int().min(1).max(5),
  text: z.string().min(1).max(1000),
})

export default defineEventHandler(async (event) => {
  const session = await getUserSession(event)
  const phone = (session.user as { phone?: string } | undefined)?.phone
  if (!phone) {
    throw createError({ statusCode: 401, statusMessage: 'Authentication required' })
  }

  const body = bodySchema.parse(await readBody(event))
  const store = getReviewStore()
  const blocking = store.find(r =>
    r.perfumeSlug === body.perfumeSlug
    && r.authorPhone === phone
    && (r.status === 'pending' || r.status === 'verified'),
  )
  if (blocking) {
    throw createError({ statusCode: 409, statusMessage: 'Review already exists' })
  }

  const review = {
    id: `rev_${Date.now()}`,
    perfumeSlug: body.perfumeSlug,
    ranking: body.ranking,
    text: body.text,
    status: 'pending' as const,
    authorPhone: phone,
    authorOrderStates: [] as string[],
  }
  store.push(review)
  return { ok: true, review: { id: review.id, status: review.status } }
})
