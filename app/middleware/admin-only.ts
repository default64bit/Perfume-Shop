export default defineNuxtRouteMiddleware(async () => {
  // Spec: guests and non-admins get 404 for admin panel addresses.
  // Session wiring via nuxt-auth-utils; until a session exists, deny with 404.
  try {
    const { loggedIn, user } = useUserSession()
    const u = user.value as { kind?: string, disabledAt?: string | null } | null
    if (!loggedIn.value || !u || u.kind !== 'ADMIN' || u.disabledAt) {
      throw createError({ statusCode: 404, statusMessage: 'Page not found' })
    }
  } catch (error: unknown) {
    const err = error as { statusCode?: number }
    if (err?.statusCode === 404) throw error
    throw createError({ statusCode: 404, statusMessage: 'Page not found' })
  }
})
