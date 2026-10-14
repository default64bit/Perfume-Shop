/**
 * On first run, create default admin from env when missing.
 * ADMIN_PHONE required; ADMIN_NAME optional.
 */
export async function seedDefaultAdmin(prisma: {
  user: {
    findFirst: Function
    create: Function
  }
  role: {
    findFirst: Function
    create: Function
  }
  permission: {
    findMany: Function
  }
}) {
  const phone = process.env.ADMIN_PHONE
  if (!phone) return

  const existing = await prisma.user.findFirst({
    where: { isDefaultAdmin: true },
  })
  if (existing) return

  let superRole = await prisma.role.findFirst({ where: { isSuper: true } })
  if (!superRole) {
    const permissions = await prisma.permission.findMany()
    superRole = await prisma.role.create({
      data: {
        name: 'super',
        isSuper: true,
        permissions: {
          create: permissions.map((p: { id: string }) => ({ permissionId: p.id })),
        },
      },
    })
  }

  await prisma.user.create({
    data: {
      phone,
      name: process.env.ADMIN_NAME || null,
      kind: 'ADMIN',
      isDefaultAdmin: true,
      roles: {
        create: [{ roleId: superRole.id }],
      },
    },
  })
}
