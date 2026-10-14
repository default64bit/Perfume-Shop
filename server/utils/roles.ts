export type Role = {
  id: string
  name: string
  isSuper: boolean
  permissionKeys: string[]
}

const permissions = [
  'perfume.availability',
  'perfume.create',
  'bottle-size.create',
  'discount.create',
  'verify-review',
  'role.manage',
  'admin.create',
  'user.disable',
]

const roles: Role[] = [
  {
    id: 'role_super',
    name: 'super',
    isSuper: true,
    permissionKeys: [...permissions],
  },
]

export function listPermissions() {
  return [...permissions]
}

export function listRoles() {
  return roles.map(r => ({ ...r, permissionKeys: [...r.permissionKeys] }))
}

export function ensureSuperHasPermission(key: string) {
  if (!permissions.includes(key)) permissions.push(key)
  const superRole = roles.find(r => r.isSuper)!
  if (!superRole.permissionKeys.includes(key)) {
    superRole.permissionKeys.push(key)
  }
}

export function deleteRole(id: string) {
  const role = roles.find(r => r.id === id)
  if (!role) return { ok: false as const, reason: 'missing' as const }
  if (role.isSuper) return { ok: false as const, reason: 'super' as const }
  const idx = roles.findIndex(r => r.id === id)
  roles.splice(idx, 1)
  return { ok: true as const }
}
