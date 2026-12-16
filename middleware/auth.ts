import type { AuthenticatedUserResponse } from '../utils/kayaHomesApi'

const roleDestinations = {
  CONSUMER: '/customer',
  PROFESSIONAL: '/agent',
  ADMIN: '/dashboard'
} as const

export default defineNuxtRouteMiddleware(async (to) => {
  if (import.meta.server) return

  const requiredRole = to.meta.requiredRole
  if (!requiredRole) return

  const api = useKayaHomesApi()
  if (!api.hasAccessToken()) {
    return navigateTo({ path: '/', query: { auth: 'required' } }, { replace: true })
  }

  try {
    const response: AuthenticatedUserResponse = await api.getCurrentUser()
    const user = 'user' in response ? response.user : response
    if (user.role !== requiredRole) {
      return navigateTo(roleDestinations[user.role], { replace: true })
    }
  } catch (error) {
    if (!api.hasAccessToken()) {
      return navigateTo({ path: '/', query: { auth: 'expired' } }, { replace: true })
    }
    throw error
  }
})
