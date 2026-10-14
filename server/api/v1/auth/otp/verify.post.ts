import { z } from 'zod'
import { verifyOtp } from '../../../../utils/otp'

const bodySchema = z.object({
  phone: z.string().min(8),
  code: z.string().min(4).max(8),
})

export default defineEventHandler(async (event) => {
  const body = bodySchema.parse(await readBody(event))
  const result = verifyOtp(body.phone, body.code)

  if (!result.ok) {
    const status
      = result.reason === 'expired' ? 410
        : result.reason === 'too_many' ? 429
          : 401
    throw createError({
      statusCode: status,
      statusMessage: result.reason,
      data: { reason: result.reason },
    })
  }

  const config = useRuntimeConfig()
  const isAdmin = body.phone === config.adminPhone

  await setUserSession(event, {
    user: {
      phone: body.phone,
      kind: isAdmin ? 'ADMIN' : 'NORMAL',
      permissions: isAdmin ? ['*'] : [],
      disabledAt: null,
    },
  })

  return { ok: true, kind: isAdmin ? 'ADMIN' : 'NORMAL' }
})
