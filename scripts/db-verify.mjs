#!/usr/bin/env node
/**
 * Verify DB connectivity and baseline seed markers.
 * Exits non-zero when any required check fails.
 */
import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()
const BOTTLE_SIZES_ML = [10, 20, 30, 50, 100]

async function fail(message) {
  console.error(`db-verify: FAIL — ${message}`)
  await prisma.$disconnect().catch(() => {})
  process.exit(1)
}

async function main() {
  const adminPhone = process.env.ADMIN_PHONE
  if (!adminPhone) {
    await fail('ADMIN_PHONE is required')
  }

  try {
    await prisma.$queryRaw`SELECT 1`
  } catch (err) {
    await fail(`cannot connect: ${err.message}`)
  }
  console.log('db-verify: connection OK')

  const admin = await prisma.user.findFirst({
    where: {
      phone: adminPhone,
      isDefaultAdmin: true,
      kind: 'ADMIN',
      deletedAt: null,
    },
  })
  if (!admin) {
    await fail(`default admin missing for ADMIN_PHONE=${adminPhone}`)
  }
  console.log('db-verify: default admin OK')

  const superRole = await prisma.role.findFirst({ where: { isSuper: true } })
  if (!superRole) {
    await fail('super role missing')
  }
  console.log('db-verify: super role OK')

  const permissionCount = await prisma.permission.count()
  if (permissionCount < 1) {
    await fail('no permissions seeded')
  }
  console.log(`db-verify: permissions OK (${permissionCount})`)

  const sizes = await prisma.bottleSize.findMany({
    where: { millilitres: { in: BOTTLE_SIZES_ML } },
  })
  const found = new Set(sizes.map((s) => s.millilitres))
  const missing = BOTTLE_SIZES_ML.filter((ml) => !found.has(ml))
  if (missing.length) {
    await fail(`missing bottle sizes: ${missing.join(', ')}`)
  }
  console.log('db-verify: bottle sizes OK')

  console.log('db-verify: all checks passed')
}

main()
  .catch(async (err) => {
    console.error('db-verify: failed', err)
    await prisma.$disconnect().catch(() => {})
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
