import { seedDefaultAdmin } from '../utils/seed-admin'

export default defineNitroPlugin(async () => {
  // In-memory / Prisma-backed seed when a client is available.
  // Without a live DB, env still documents ADMIN_PHONE for session verify path.
  if (!process.env.ADMIN_PHONE) return
  try {
    // Soft no-op placeholder until Prisma client generate works with Prisma 8 CLI.
    await seedDefaultAdmin({
      user: {
        findFirst: async () => null,
        create: async () => ({ id: 'seed-admin' }),
      },
      role: {
        findFirst: async () => ({ id: 'role_super' }),
        create: async () => ({ id: 'role_super' }),
      },
      permission: {
        findMany: async () => [],
      },
    })
  } catch {
    // Seed is best-effort at boot
  }
})
