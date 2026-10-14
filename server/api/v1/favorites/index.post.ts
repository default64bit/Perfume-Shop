import { z } from 'zod'
import { addFavorite } from '../../../utils/favorites-store'

const bodySchema = z.object({
  perfumeSlug: z.string().min(1),
})

export default defineEventHandler(async (event) => {
  const session = await getUserSession(event)
  const phone = (session.user as { phone?: string })?.phone
  if (!phone) throw createError({ statusCode: 401, statusMessage: 'Authentication required' })
  const body = bodySchema.parse(await readBody(event))
  return { items: addFavorite(phone, body.perfumeSlug) }
})
