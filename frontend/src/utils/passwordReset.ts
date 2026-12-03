/**
 * FE-040 / 03-page-specs §4.6.1: public password-reset application.
 *
 * The backend normalises the same values (schemas/auth.py):
 * - username: 3–32 chars, letters / digits / underscore / Chinese
 * - email: optional, max 128, only checked for a minimal shape
 * - reason: optional, max 255
 *
 * The form never reveals whether an account exists; validation only keeps
 * obviously malformed input from reaching the API.
 */

export const RESET_USERNAME_MIN = 3
export const RESET_USERNAME_MAX = 32
export const RESET_EMAIL_MAX = 128
export const RESET_REASON_MAX = 255

const USERNAME_PATTERN = /^[A-Za-z0-9_\u4e00-\u9fff]+$/

export interface PasswordResetInput {
  username: string
  email: string
  reason: string
}

export type PasswordResetField = 'username' | 'email' | 'reason'

export type PasswordResetErrors = Record<PasswordResetField, string>

export function emptyPasswordResetErrors(): PasswordResetErrors {
  return {
    username: '',
    email: '',
    reason: '',
  }
}

export function validatePasswordResetInput(input: PasswordResetInput): PasswordResetErrors {
  const errors = emptyPasswordResetErrors()
  const username = input.username.trim()

  if (!username) {
    errors.username = '请输入用户名'
  } else if (username.length < RESET_USERNAME_MIN || username.length > RESET_USERNAME_MAX) {
    errors.username = `用户名为 ${RESET_USERNAME_MIN}–${RESET_USERNAME_MAX} 个字符`
  } else if (!USERNAME_PATTERN.test(username)) {
    errors.username = '用户名只能包含字母、数字、下划线、中文'
  }

  const email = input.email.trim()
  if (email) {
    if (email.length > RESET_EMAIL_MAX) {
      errors.email = `邮箱最多 ${RESET_EMAIL_MAX} 个字符`
    } else if (!email.includes('@')) {
      errors.email = '邮箱格式不正确'
    }
  }

  if (input.reason.trim().length > RESET_REASON_MAX) {
    errors.reason = `说明最多 ${RESET_REASON_MAX} 个字符`
  }

  return errors
}

export function hasPasswordResetErrors(errors: PasswordResetErrors): boolean {
  return Object.values(errors).some((message) => message.length > 0)
}
