import axios from 'axios'
import { clearAuthToken, getAuthToken } from './authToken'
import { ApiError, normalizeApiError } from './errors'

const DEFAULT_BASE_URL = '/api/v1'
const REQUEST_TIMEOUT_MS = 120_000
// 这些端点自己解释 401/403：登录失败、改密时当前密码错误，以及登录接口的
// TEMP_PASSWORD_EXPIRED / ACCOUNT_DISABLED。不能触发全局“清 token + 跳登录”，
// 否则改密输错一次或换临时密码登录就被踢出表单。
const AUTH_ENDPOINTS_WITH_OWN_AUTH_ERRORS = [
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

export type AuthGateAction =
  | 'password-change-required'
  | 'temp-password-expired'
  | 'account-disabled'
  | null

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

export function resolveAuthGateAction(
  apiError: Pick<ApiError, 'status' | 'code'>,
  url: string | undefined,
): AuthGateAction {
  if (apiError.status !== 403) return null

  if (apiError.code === 'PASSWORD_CHANGE_REQUIRED') return 'password-change-required'

  // Login reports expiry/disable inline; clearing the token and re-routing
  // from inside the login request would wipe the form.
  const ownLoginError = Boolean(url && isAuthEndpoint(url) && url.endsWith('/auth/login'))
  if (apiError.code === 'TEMP_PASSWORD_EXPIRED' && !ownLoginError) return 'temp-password-expired'
  if (apiError.code === 'ACCOUNT_DISABLED' && !ownLoginError) return 'account-disabled'
  return null
}

function handleAuthGate(apiError: ApiError, url: string | undefined): void {
  const action = resolveAuthGateAction(apiError, url)
  if (!action) return

  if (action === 'password-change-required') {
    authGateHandlers?.onPasswordChangeRequired?.()
    return
  }

  clearAuthToken()
  if (action === 'temp-password-expired') authGateHandlers?.onTempPasswordExpired?.()
  if (action === 'account-disabled') authGateHandlers?.onAccountDisabled?.()
}

function isAuthEndpoint(url: string | undefined): boolean {
  if (!url) return false
  return AUTH_ENDPOINTS_WITH_OWN_AUTH_ERRORS.some((path) => url === path || url.endsWith(path))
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
