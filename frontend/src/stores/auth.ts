import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import * as authApi from '../api/auth'
import { normalizeApiError } from '../api/errors'
import type { AuthResponse, LoginPayload, RegisterPayload, User } from '../api/types'

export const useAuthStore = defineStore('auth', () => {
  const user = ref<User | null>(null)
  const loading = ref(false)
  const error = ref<string | null>(null)
  const errorCode = ref<string | null>(null)
  const mustChangePassword = ref(false)
  // TODO(32 §3.1): UserResponse does not expose this yet. Until R1 lands,
  // the backend TEMP_PASSWORD_EXPIRED 403 remains the authoritative fallback.
  const tempPasswordExpiresAt = ref<string | null>(null)

  const isAuthenticated = computed(() => user.value !== null)

  function applySession(response: AuthResponse): void {
    user.value = response.user
    mustChangePassword.value =
      response.must_change_password === true || response.user.must_change_password === true
    tempPasswordExpiresAt.value = response.user.temp_password_expires_at ?? null
    error.value = null
    errorCode.value = null
  }

  function clearSession(): void {
    user.value = null
    error.value = null
    errorCode.value = null
    mustChangePassword.value = false
    tempPasswordExpiresAt.value = null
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

  async function logout(): Promise<void> {
    try {
      await authApi.logout()
    } catch {
      // The cookie may already be gone; the local session must still clear.
    }
    clearSession()
  }

  /** Boot-time restore: the HttpOnly cookie is the only source of truth. */
  async function restore(): Promise<void> {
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
    user,
    isAuthenticated,
    loading,
    error,
    errorCode,
    mustChangePassword,
    tempPasswordExpiresAt,
    login,
    register,
    fetchMe,
    logout,
    clearSession,
    restore,
    clearError,
    markPasswordChangeRequired,
  }
})
