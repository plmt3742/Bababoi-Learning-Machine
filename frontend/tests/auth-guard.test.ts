import { describe, expect, it } from 'vitest'
import { ApiError } from '../src/api/errors'
import { resolveAuthGateAction } from '../src/api/client'
import { isTempPasswordExpired, resolveAuthGuard } from '../src/utils/authGuard'
import { safeRedirectPath } from '../src/utils/redirect'

const now = Date.parse('2026-12-03T12:00:00Z')

function state(overrides: Partial<Parameters<typeof resolveAuthGuard>[0]> = {}) {
  return {
    isAuthenticated: true,
    mustChangePassword: false,
    tempPasswordExpiresAt: null,
    ...overrides,
  }
}

function target(name: string, requiresAuth = true, fullPath = `/${name}`) {
  return { name, requiresAuth, fullPath }
}

describe('isTempPasswordExpired', () => {
  it('treats missing or invalid timestamps as not expired', () => {
    expect(isTempPasswordExpired(null, now)).toBe(false)
    expect(isTempPasswordExpired('not-a-time', now)).toBe(false)
  })

  it('compares the ISO timestamp with the supplied now', () => {
    expect(isTempPasswordExpired('2026-12-03T11:59:59Z', now)).toBe(true)
    expect(isTempPasswordExpired('2026-12-03T12:00:00Z', now)).toBe(true)
    expect(isTempPasswordExpired('2026-12-03T12:00:01Z', now)).toBe(false)
  })
})

describe('resolveAuthGuard', () => {
  it('sends anonymous visitors to login with the original path', () => {
    expect(
      resolveAuthGuard(state({ isAuthenticated: false }), target('questions'), now),
    ).toEqual({
      redirect: { name: 'login', query: { redirect: '/questions' } },
      logout: false,
    })
  })

  it('clears an expired temporary-password session', () => {
    expect(
      resolveAuthGuard(
        state({ tempPasswordExpiresAt: '2026-12-03T11:00:00Z' }),
        target('settings'),
        now,
      ),
    ).toEqual({
      redirect: { name: 'login', query: { notice: 'temp-password-expired' } },
      logout: true,
    })
  })

  it('keeps a temporary-password session on settings with a redirect', () => {
    expect(resolveAuthGuard(state({ mustChangePassword: true }), target('questions'), now)).toEqual(
      {
        redirect: {
          name: 'settings',
          query: { password: 'change', redirect: '/questions' },
        },
        logout: false,
      },
    )
    expect(
      resolveAuthGuard(state({ mustChangePassword: true }), target('settings'), now),
    ).toEqual({ redirect: null, logout: false })
  })

  it('handles the public login and recovery pages', () => {
    expect(resolveAuthGuard(state(), target('login', false, '/login'), now)).toEqual({
      redirect: { name: 'home' },
      logout: false,
    })
    expect(
      resolveAuthGuard(state({ mustChangePassword: true }), target('login', false, '/login'), now),
    ).toEqual({
      redirect: { name: 'settings', query: { password: 'change' } },
      logout: false,
    })
    expect(resolveAuthGuard(state(), target('forgot-password', false), now)).toEqual({
      redirect: { name: 'home' },
      logout: false,
    })
  })

  it('lets a normal authenticated navigation through', () => {
    expect(resolveAuthGuard(state(), target('practice'), now)).toEqual({
      redirect: null,
      logout: false,
    })
  })
})

describe('resolveAuthGateAction', () => {
  const error = (status: number, code: string) => new ApiError(status, code, 'error')

  it('maps the three password/account gates', () => {
    expect(
      resolveAuthGateAction(error(403, 'PASSWORD_CHANGE_REQUIRED'), '/questions'),
    ).toBe('password-change-required')
    expect(resolveAuthGateAction(error(403, 'TEMP_PASSWORD_EXPIRED'), '/questions')).toBe(
      'temp-password-expired',
    )
    expect(resolveAuthGateAction(error(403, 'ACCOUNT_DISABLED'), '/questions')).toBe(
      'account-disabled',
    )
  })

  it('leaves login-page errors to the login form', () => {
    expect(resolveAuthGateAction(error(403, 'TEMP_PASSWORD_EXPIRED'), '/auth/login')).toBeNull()
    expect(resolveAuthGateAction(error(403, 'ACCOUNT_DISABLED'), '/auth/login')).toBeNull()
    expect(
      resolveAuthGateAction(error(403, 'PASSWORD_CHANGE_REQUIRED'), '/auth/login'),
    ).toBe('password-change-required')
  })

  it('ignores non-403 errors', () => {
    expect(resolveAuthGateAction(error(401, 'TEMP_PASSWORD_EXPIRED'), '/questions')).toBeNull()
  })
})

describe('safeRedirectPath', () => {
  it('accepts same-origin paths and rejects open redirects', () => {
    expect(safeRedirectPath('/questions?page=2')).toBe('/questions?page=2')
    expect(safeRedirectPath('//evil.example')).toBe('/')
    expect(safeRedirectPath('/\\evil.example')).toBe('/')
    expect(safeRedirectPath('https://evil.example')).toBe('/')
    expect(safeRedirectPath(undefined, '/fallback')).toBe('/fallback')
  })
})
