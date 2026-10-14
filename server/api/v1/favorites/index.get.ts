import { listFavorites } from '../../../utils/favorites-store'
import { getPerfumeBySlug } from '../../../utils/catalog'

export default defineEventHandler(async (event) => {
  const session = await getUserSession(event)
  const phone = (session.user as { phone?: string })?.phone
  if (!phone) throw createError({ statusCode: 401, statusMessage: 'Authentication required' })

  return {
    items: listFavorites(phone)
      .map(slug => getPerfumeBySlug(slug))
      .filter(Boolean),
  }
})
