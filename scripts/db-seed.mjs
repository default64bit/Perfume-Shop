#!/usr/bin/env node
/**
 * Idempotent baseline seed: permissions, super role, default admin, bottle sizes.
 * Safe to re-run — does not wipe shopper data or duplicate the default admin.
 */
import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

const PERMISSION_KEYS = [
  'perfume.create',
  'perfume.update',
  'perfume.delete',
  'perfume.availability',
  'bottle.create',
  'discount.create',
  'review.verify',
  'review.reject',
  'landing.slider',
  'order.update',
  'role.manage',
  'admin.create',
  'admin.demote',
  'admin.disable',
  'admin.delete',
  'user.create',
  'user.disable',
  'user.delete',
]

const BOTTLE_SIZES_ML = [10, 20, 30, 50, 100]

async function main() {
  const adminPhone = process.env.ADMIN_PHONE
  if (!adminPhone) {
    console.error('db-seed: ADMIN_PHONE is required')
    process.exit(1)
  }
  const adminName = process.env.ADMIN_NAME || 'Default Admin'

  console.log('db-seed: upserting permissions')
  const permissions = []
  for (const key of PERMISSION_KEYS) {
    const p = await prisma.permission.upsert({
      where: { key },
      create: { key },
      update: {},
    })
    permissions.push(p)
  }

  console.log('db-seed: upserting super role')
  let superRole = await prisma.role.findFirst({ where: { isSuper: true } })
  if (!superRole) {
    superRole = await prisma.role.create({
      data: { name: 'super', isSuper: true },
    })
  } else if (superRole.name !== 'super') {
    // Keep existing super row; name is informational.
  }

  for (const permission of permissions) {
    await prisma.rolePermission.upsert({
      where: {
        roleId_permissionId: {
          roleId: superRole.id,
          permissionId: permission.id,
        },
      },
      create: {
        roleId: superRole.id,
        permissionId: permission.id,
      },
      update: {},
    })
  }

  console.log('db-seed: ensuring default admin', adminPhone)
  let admin = await prisma.user.findUnique({ where: { phone: adminPhone } })
  if (!admin) {
    admin = await prisma.user.create({
      data: {
        phone: adminPhone,
        name: adminName,
        kind: 'ADMIN',
        isDefaultAdmin: true,
      },
    })
  } else {
    admin = await prisma.user.update({
      where: { id: admin.id },
      data: {
        kind: 'ADMIN',
        isDefaultAdmin: true,
        name: admin.name || adminName,
        deletedAt: null,
        disabledAt: null,
      },
    })
  }

  await prisma.adminRoleAssignment.upsert({
    where: {
      userId_roleId: {
        userId: admin.id,
        roleId: superRole.id,
      },
    },
    create: {
      userId: admin.id,
      roleId: superRole.id,
    },
    update: {},
  })

  console.log('db-seed: ensuring bottle sizes', BOTTLE_SIZES_ML.join(','))
  for (const millilitres of BOTTLE_SIZES_ML) {
    await prisma.bottleSize.upsert({
      where: { millilitres },
      create: { millilitres },
      update: {},
    })
  }

  console.log('db-seed: done')
}

main()
  .catch((err) => {
    console.error('db-seed: failed', err)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
