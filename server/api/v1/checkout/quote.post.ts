import { z } from 'zod'
import { applyDiscountCode } from '../../../utils/discount'
import { getPerfumeBySlug } from '../../../utils/catalog'

const bodySchema = z.object({
  lines: z.array(z.object({
    perfumeSlug: z.string(),
    bottleSizeMl: z.number().int().positive(),
    quantity: z.number().int().positive(),
  })).min(1),
  discountCode: z.string().optional(),
  currencyUnit: z.enum(['TOMAN', 'RIAL']).default('TOMAN'),
})

export default defineEventHandler(async (event) => {
  const body = bodySchema.parse(await readBody(event))
  let payable = 0

  for (const line of body.lines) {
    const perfume = getPerfumeBySlug(line.perfumeSlug)
    if (!perfume) {
      throw createError({ statusCode: 404, statusMessage: `Unknown perfume ${line.perfumeSlug}` })
    }
    if (perfume.unavailable) {
      throw createError({ statusCode: 409, statusMessage: 'Perfume is unavailable' })
    }
    const unit = perfume.prices[line.bottleSizeMl]
    if (unit == null) {
      throw createError({ statusCode: 400, statusMessage: 'Bottle size not offered' })
    }
    payable += unit * line.quantity
  }

  const discounted = applyDiscountCode(body.discountCode, payable)
  return {
    currencyUnit: body.currencyUnit,
    subtotal: payable,
    payable: discounted.payable,
    reduction: discounted.reduction,
    recognized: discounted.recognized,
  }
})
