import { describe, expect, it } from 'vitest'
import {
  emptyPasswordResetErrors,
  hasPasswordResetErrors,
  validatePasswordResetInput,
} from '../src/utils/passwordReset'

const validInput = {
  username: 'student01',
  email: 'student01@example.com',
  reason: '忘记密码',
}

describe('password reset application validation', () => {
  it('accepts a valid application', () => {
    const errors = validatePasswordResetInput(validInput)

    expect(hasPasswordResetErrors(errors)).toBe(false)
    expect(errors).toEqual(emptyPasswordResetErrors())
  })

  it('accepts Chinese usernames and an empty optional section', () => {
    const errors = validatePasswordResetInput({
      username: '张三丰',
      email: '',
      reason: '',
    })

    expect(hasPasswordResetErrors(errors)).toBe(false)
  })

  it('rejects usernames outside the backend charset and length limits', () => {
    expect(
      validatePasswordResetInput({ ...validInput, username: 'ab' }).username,
    ).toContain('3–32')
    expect(
      validatePasswordResetInput({ ...validInput, username: 'student-01' }).username,
    ).toContain('字母、数字')
  })

  it('only checks the optional email shape and length', () => {
    expect(
      validatePasswordResetInput({ ...validInput, email: 'student01' }).email,
    ).toContain('格式')
    expect(
      validatePasswordResetInput({ ...validInput, email: `${'a'.repeat(130)}@x.cn` }).email,
    ).toContain('128')
  })

  it('caps the optional reason at 255 characters', () => {
    expect(
      validatePasswordResetInput({ ...validInput, reason: '说'.repeat(256) }).reason,
    ).toContain('255')
  })
})
