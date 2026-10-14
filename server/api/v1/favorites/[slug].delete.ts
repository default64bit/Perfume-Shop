import { removeFavorite } from '../../../utils/favorites-store'

export default defineEventHandler(async (event) => {
  const session = await getUserSession(event)
  const phone = (session.user as { phone?: string })?.phone
  if (!phone) throw createError({ statusCode: 401, statusMessage: 'Authentication required' })
  const slug = getRouterParam(event, 'slug')!
  return { items: removeFavorite(phone, slug) }
})
