import type { AuthenticatedUser } from '../utils/kayaHomesApi'

declare module 'vue-router' {
  interface RouteMeta {
    requiredRole?: AuthenticatedUser['role']
  }
}

export {}
