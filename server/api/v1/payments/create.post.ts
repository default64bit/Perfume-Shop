import { z } from 'zod'
import { getPaymentProvider } from '../../../utils/payment-provider'

const bodySchema = z.object({
  amount: z.number().int().positive(),
  currencyUnit: z.enum(['TOMAN', 'RIAL']).default('TOMAN'),
  kind: z.enum(['order', 'wallet']).default('order'),
  referenceId: z.string().min(1),
  callbackPath: z.string().default('/api/v1/payments/callback'),
})

export default defineEventHandler(async (event) => {
  const body = bodySchema.parse(await readBody(event))
  const config = useRuntimeConfig()
  // Merchant secret stays server-only via runtimeConfig / env
  void config.zarinpalMerchantId

  const requestOrigin = getRequestURL(event).origin
  const provider = getPaymentProvider()
  const payment = await provider.createPayment({
    amount: body.amount,
    currencyUnit: body.currencyUnit,
    callbackUrl: `${requestOrigin}${body.callbackPath}`,
    description: `${body.kind}:${body.referenceId}`,
    metadata: { referenceId: body.referenceId, kind: body.kind },
  })

  return {
    authority: payment.authority,
    redirectUrl: payment.redirectUrl,
    amount: body.amount,
    currencyUnit: body.currencyUnit,
  }
})
