import { parseApiTime } from './time'

export interface AuthGuardState {
  isAuthenticated: boolean
  mustChangePassword: boolean
  tempPasswordExpiresAt: string | null
}

export interface AuthGuardTarget {
  name: string | null
  fullPath: string
  requiresAuth: boolean
}

export interface AuthGuardRedirect {
  name: string
  query?: Record<string, string>
}

export interface AuthGuardDecision {
  redirect: AuthGuardRedirect | null
  logout: boolean
}

/** A null/invalid expiry is not "expired"; the backend 403 remains the fallback. */
export function isTempPasswordExpired(
  expiresAt: string | null | undefined,
  now: number = Date.now(),
): boolean {
  if (!expiresAt) return false
  const parsed = parseApiTime(expiresAt)
  return !Number.isNaN(parsed.getTime()) && parsed.getTime() <= now
}

export function resolveAuthGuard(
  state: AuthGuardState,
  target: AuthGuardTarget,
  now: number = Date.now(),
): AuthGuardDecision {
  if (target.requiresAuth && !state.isAuthenticated) {
    return {
      redirect: { name: 'login', query: { redirect: target.fullPath } },
      logout: false,
    }
  }

  if (state.isAuthenticated && isTempPasswordExpired(state.tempPasswordExpiresAt, now)) {
    return {
      redirect: { name: 'login', query: { notice: 'temp-password-expired' } },
      logout: true,
    }
  }

  if (state.isAuthenticated && target.name === 'login') {
    if (state.mustChangePassword) {
      return { redirect: { name: 'settings', query: { password: 'change' } }, logout: false }
    }
    return { redirect: { name: 'home' }, logout: false }
  }

  if (state.isAuthenticated && state.mustChangePassword) {
    if (target.name === 'settings') return { redirect: null, logout: false }
    return {
      redirect: {
        name: 'settings',
        query: { password: 'change', redirect: target.fullPath },
      },
      logout: false,
    }
  }

  if (state.isAuthenticated && target.name === 'forgot-password') {
    return { redirect: { name: 'home' }, logout: false }
  }

  return { redirect: null, logout: false }
}
