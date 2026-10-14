import { z } from 'zod'
import { createUser } from '../../../../utils/admin-users'

const bodySchema = z.object({
  phone: z.string().min(8),
  name: z.string().optional(),
  kind: z.enum(['NORMAL', 'ADMIN']),
  roleIds: z.array(z.string()).optional(),
})

export default defineEventHandler(async (event) => {
  const session = await getUserSession(event).catch(() => null)
  const user = session?.user as { kind?: string, permissions?: string[] } | undefined
  if (!user || user.kind !== 'ADMIN') {
    throw createError({ statusCode: 404, statusMessage: 'Not Found' })
  }
  const can = user.permissions?.includes('admin.create') || user.permissions?.includes('*')
  if (!can) throw createError({ statusCode: 403, statusMessage: 'Forbidden' })

  const body = bodySchema.parse(await readBody(event))
  const result = createUser(body)
  if (!result.ok) throw createError({ statusCode: 400, statusMessage: result.reason })
  return result.user
})
