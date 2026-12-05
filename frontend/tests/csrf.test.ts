import { afterEach, describe, expect, it, vi } from 'vitest'
import { getCsrfToken, needsCsrf } from '../src/api/csrf'

function stubCookie(value: string): void {
  vi.stubGlobal('document', {
    get cookie() {
      return value
    },
  })
}

describe('csrf helpers', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('marks only unsafe methods as needing a token', () => {
    expect(needsCsrf('get')).toBe(false)
    expect(needsCsrf('HEAD')).toBe(false)
    expect(needsCsrf('post')).toBe(true)
    expect(needsCsrf('PUT')).toBe(true)
    expect(needsCsrf('patch')).toBe(true)
    expect(needsCsrf('delete')).toBe(true)
  })

  it('reads the double-submit cookie', () => {
    stubCookie('bababoi_csrf=token%2Bvalue; other=1')
    expect(getCsrfToken()).toBe('token+value')
  })

  it('returns an empty string when the cookie is absent', () => {
    stubCookie('other=1')
    expect(getCsrfToken()).toBe('')
  })
})
