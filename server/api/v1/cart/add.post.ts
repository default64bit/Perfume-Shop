import { z } from 'zod'
import { getPerfumeBySlug } from '../../../utils/catalog'

const bodySchema = z.object({
  perfumeId: z.string().min(1),
  bottleSizeMl: z.number().int().positive(),
  quantity: z.number().int().positive().default(1),
})

export default defineEventHandler(async (event) => {
  const body = bodySchema.parse(await readBody(event))
  const perfume = getPerfumeBySlug(body.perfumeId)

  if (!perfume) {
    throw createError({ statusCode: 404, statusMessage: 'Perfume not found' })
  }
  if (perfume.unavailable) {
    throw createError({
      statusCode: 409,
      statusMessage: 'Perfume is unavailable',
    })
  }
  if (perfume.prices[body.bottleSizeMl] == null) {
    throw createError({ statusCode: 400, statusMessage: 'Bottle size not offered' })
  }

  return {
    ok: true,
    line: {
      perfumeId: perfume.slug,
      bottleSizeMl: body.bottleSizeMl,
      quantity: body.quantity,
      unitPrice: perfume.prices[body.bottleSizeMl],
    },
  }
})
