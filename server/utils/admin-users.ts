export type AdminUser = {
  id: string
  phone: string
  name: string | null
  kind: 'NORMAL' | 'ADMIN'
  disabledAt: string | null
  deletedAt: string | null
  isDefaultAdmin: boolean
  roleIds: string[]
}

const users: AdminUser[] = []

export function listUsers() {
  return users.map(u => ({ ...u, roleIds: [...u.roleIds] }))
}

export function createUser(input: {
  phone: string
  name?: string | null
  kind: 'NORMAL' | 'ADMIN'
  roleIds?: string[]
  isDefaultAdmin?: boolean
}) {
  if (input.kind === 'ADMIN' && (!input.roleIds || input.roleIds.length === 0)) {
    return { ok: false as const, reason: 'role_required' as const }
  }
  const user: AdminUser = {
    id: `u_${Date.now()}`,
    phone: input.phone,
    name: input.name ?? null,
    kind: input.kind,
    disabledAt: null,
    deletedAt: null,
    isDefaultAdmin: !!input.isDefaultAdmin,
    roleIds: input.roleIds ?? [],
  }
  users.push(user)
  return { ok: true as const, user }
}

export function demoteAdmin(id: string) {
  const user = users.find(u => u.id === id)
  if (!user) return { ok: false as const, reason: 'missing' as const }
  if (user.isDefaultAdmin) return { ok: false as const, reason: 'default' as const }
  user.kind = 'NORMAL'
  user.roleIds = []
  return { ok: true as const, user }
}

export function disableUser(id: string) {
  const user = users.find(u => u.id === id)
  if (!user) return { ok: false as const, reason: 'missing' as const }
  if (user.isDefaultAdmin) return { ok: false as const, reason: 'default' as const }
  user.disabledAt = new Date().toISOString()
  return { ok: true as const, user }
}

export function ensureDefaultAdmin(phone: string, name?: string | null) {
  if (users.some(u => u.isDefaultAdmin)) return users.find(u => u.isDefaultAdmin)!
  const created = createUser({
    phone,
    name,
    kind: 'ADMIN',
    roleIds: ['role_super'],
    isDefaultAdmin: true,
  })
  return created.ok ? created.user : null
}
