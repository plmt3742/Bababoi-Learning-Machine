import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import * as authApi from '../api/auth'
import { clearAuthToken, getAuthToken, setAuthToken } from '../api/authToken'
import { normalizeApiError } from '../api/errors'
import type { AuthResponse, LoginPayload, RegisterPayload, User } from '../api/types'
import { parseApiTime } from '../utils/time'

export const useAuthStore = defineStore('auth', () => {
  const token = ref<string | null>(getAuthToken())
  const user = ref<User | null>(null)
  const loading = ref(false)
  const error = ref<string | null>(null)
  const errorCode = ref<string | null>(null)
  const mustChangePassword = ref(false)
  const tempPasswordExpiresAt = ref<string | null>(null)

  const isAuthenticated = computed(() => token.value !== null)
  const tempPasswordExpired = computed(() => {
    if (!tempPasswordExpiresAt.value) return false
    const expiresAt = parseApiTime(tempPasswordExpiresAt.value)
    return !Number.isNaN(expiresAt.getTime()) && expiresAt.getTime() <= Date.now()
  })

  function applySession(response: AuthResponse): void {
    token.value = response.access_token
    setAuthToken(response.access_token)
    user.value = response.user
    mustChangePassword.value =
      response.must_change_password === true || response.user.must_change_password === true
    tempPasswordExpiresAt.value = response.user.temp_password_expires_at ?? null
    error.value = null
    errorCode.value = null
  }

  function clearSession(): void {
    token.value = null
    user.value = null
    error.value = null
    errorCode.value = null
    mustChangePassword.value = false
    tempPasswordExpiresAt.value = null
    clearAuthToken()
  }

  async function login(payload: LoginPayload): Promise<User> {
    loading.value = true
    error.value = null

    try {
      const response = await authApi.login(payload)
      applySession(response)
      return response.user
    } catch (cause) {
      const apiError = normalizeApiError(cause)
      error.value = apiError.message
      errorCode.value = apiError.code
      throw apiError
    } finally {
      loading.value = false
    }
  }

  async function register(payload: RegisterPayload): Promise<User> {
    loading.value = true
    error.value = null

    try {
      const response = await authApi.register(payload)
      applySession(response)
      return response.user
    } catch (cause) {
      const apiError = normalizeApiError(cause)
      error.value = apiError.message
      errorCode.value = apiError.code
      throw apiError
    } finally {
      loading.value = false
    }
  }

  async function fetchMe(): Promise<User | null> {
    token.value = getAuthToken()
    if (!token.value) {
      user.value = null
      return null
    }

    loading.value = true
    try {
      const currentUser = await authApi.me()
      user.value = currentUser
      mustChangePassword.value = currentUser.must_change_password === true
      tempPasswordExpiresAt.value = currentUser.temp_password_expires_at ?? null
      return currentUser
    } catch (cause) {
      const apiError = normalizeApiError(cause)
      if (apiError.status === 401 || apiError.code === 'ACCOUNT_DISABLED') clearSession()
      else {
        error.value = apiError.message
        errorCode.value = apiError.code
      }
      throw apiError
    } finally {
      loading.value = false
    }
  }

  function logout(): void {
    clearSession()
  }

  /** Boot-time restore: keep a valid token, drop one the backend rejects. */
  async function restore(): Promise<void> {
    token.value = getAuthToken()
    if (!token.value) {
      user.value = null
      return
    }

    try {
      await fetchMe()
    } catch {
      // fetchMe clears auth on 401 and stores a friendly message otherwise.
    }
  }

  function clearError(): void {
    error.value = null
    errorCode.value = null
  }

  /** FE-040: a 403 PASSWORD_CHANGE_REQUIRED means the session is valid but gated. */
  function markPasswordChangeRequired(): void {
    mustChangePassword.value = true
  }

  return {
    token,
    user,
    isAuthenticated,
    loading,
    error,
    errorCode,
    mustChangePassword,
    tempPasswordExpiresAt,
    tempPasswordExpired,
    login,
    register,
    fetchMe,
    logout,
    restore,
    clearError,
    markPasswordChangeRequired,
  }
})
