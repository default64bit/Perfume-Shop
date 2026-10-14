import { z } from 'zod'
import { requestOtp } from '../../../../utils/otp'

const bodySchema = z.object({
  phone: z.string().min(8),
})

export default defineEventHandler(async (event) => {
  const body = bodySchema.parse(await readBody(event))
  const result = requestOtp(body.phone)

  if (!result.ok && result.reason === 'too_soon') {
    throw createError({ statusCode: 429, statusMessage: 'SMS interval is 30 seconds' })
  }

  return {
    ok: true,
    resent: 'resent' in result ? result.resent : false,
    // Test mode auto-fills — never send real SMS secrets to client in production providers
    code: result.code,
  }
})
