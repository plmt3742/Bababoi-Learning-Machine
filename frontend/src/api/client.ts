import axios from 'axios'
import { clearAuthToken, getAuthToken } from './authToken'
import { ApiError, normalizeApiError } from './errors'

const DEFAULT_BASE_URL = '/api/v1'
const REQUEST_TIMEOUT_MS = 120_000
// 401 在接口内部有业务含义的端点：登录失败、改密时当前密码错误。
// 它们不能触发全局“清 token + 跳登录”，否则改密输错一次就被踢出。
const AUTH_ENDPOINTS_WITH_OWN_401 = [
  '/auth/login',
  '/auth/register',
  '/auth/change-password',
]

const apiClient = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL?.trim() || DEFAULT_BASE_URL,
  timeout: REQUEST_TIMEOUT_MS,
  headers: { 'Content-Type': 'application/json' },
})

export type UnauthorizedHandler = (error: ApiError) => void

/**
 * FE-040: business endpoints answer 403 when a temporary password must be
 * changed or has expired. These are session-state transitions, not generic
 * request failures, so main.ts registers handlers that keep/kill the token and
 * route the user to the right screen.
 */
export interface AuthGateHandlers {
  onPasswordChangeRequired?: () => void
  onTempPasswordExpired?: () => void
  onAccountDisabled?: () => void
}

let unauthorizedHandler: UnauthorizedHandler | null = null
let authGateHandlers: AuthGateHandlers | null = null
let fallbackRedirectScheduled = false

/**
 * The Axios layer must not import stores/router (that would create a cycle).
 * main.ts registers a handler that clears Pinia state and redirects.
 */
export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  unauthorizedHandler = handler
}

export function setAuthGateHandlers(handlers: AuthGateHandlers | null): void {
  authGateHandlers = handlers
}

function handleAuthGate(apiError: ApiError, url: string | undefined): void {
  if (apiError.status !== 403) return

  if (apiError.code === 'PASSWORD_CHANGE_REQUIRED') {
    authGateHandlers?.onPasswordChangeRequired?.()
    return
  }

  if (apiError.code === 'TEMP_PASSWORD_EXPIRED') {
    // Login already reports this error inline; clearing the token and
    // re-routing from inside the login request would wipe the form.
    if (url && isAuthEndpoint(url) && url.endsWith('/auth/login')) return
    clearAuthToken()
    authGateHandlers?.onTempPasswordExpired?.()
    return
  }

  if (apiError.code === 'ACCOUNT_DISABLED') {
    if (url && isAuthEndpoint(url) && url.endsWith('/auth/login')) return
    clearAuthToken()
    authGateHandlers?.onAccountDisabled?.()
  }
}

function isAuthEndpoint(url: string | undefined): boolean {
  if (!url) return false
  return AUTH_ENDPOINTS_WITH_OWN_401.some((path) => url === path || url.endsWith(path))
}

function redirectToLoginFallback(): void {
  if (typeof window === 'undefined' || fallbackRedirectScheduled) return
  if (window.location.pathname.endsWith('/login')) return

  fallbackRedirectScheduled = true
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`
  const loginPath = `${import.meta.env.BASE_URL.replace(/\/$/, '')}/login`
  window.location.assign(`${loginPath}?redirect=${encodeURIComponent(current)}`)
}

apiClient.interceptors.request.use((config) => {
  const token = getAuthToken()
  if (token) {
    config.headers.set('Authorization', `Bearer ${token}`)
  }
  return config
})

apiClient.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    const apiError = normalizeApiError(error)
    const url = axios.isAxiosError(error) ? error.config?.url : undefined

    if (apiError.status === 401 && !isAuthEndpoint(url)) {
      clearAuthToken()
      if (unauthorizedHandler) unauthorizedHandler(apiError)
      else redirectToLoginFallback()
    }

    handleAuthGate(apiError, url)

    return Promise.reject(apiError)
  },
)

export default apiClient
