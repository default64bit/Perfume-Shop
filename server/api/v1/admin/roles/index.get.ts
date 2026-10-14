import { listPermissions, listRoles } from '../../../../utils/roles'

export default defineEventHandler(async (event) => {
  const session = await getUserSession(event).catch(() => null)
  const user = session?.user as { kind?: string } | undefined
  if (!user || user.kind !== 'ADMIN') {
    throw createError({ statusCode: 404, statusMessage: 'Not Found' })
  }
  return {
    roles: listRoles(),
    permissions: listPermissions(),
  }
})
