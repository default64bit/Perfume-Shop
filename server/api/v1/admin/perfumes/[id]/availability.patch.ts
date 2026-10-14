import { z } from 'zod'
import { setPerfumeUnavailable } from '../../../../../utils/catalog'

const bodySchema = z.object({
  unavailable: z.boolean(),
})

export default defineEventHandler(async (event) => {
  const session = await getUserSession(event).catch(() => null)
  const user = session?.user as { kind?: string, permissions?: string[] } | undefined

  if (!user || user.kind !== 'ADMIN') {
    throw createError({ statusCode: 404, statusMessage: 'Not Found' })
  }

  const canToggle = user.permissions?.includes('perfume.availability') || user.permissions?.includes('*')
  if (!canToggle) {
    throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
  }

  const id = getRouterParam(event, 'id')!
  const body = bodySchema.parse(await readBody(event))
  const perfume = setPerfumeUnavailable(id, body.unavailable)
  if (!perfume) {
    throw createError({ statusCode: 404, statusMessage: 'Perfume not found' })
  }

  return {
    id: perfume.id,
    slug: perfume.slug,
    isUnavailable: perfume.unavailable,
  }
})
