import { describe, expect, it } from 'vitest'
import { normalizeApiError } from '../src/api/errors'

function axiosError(status: number, data: unknown = '') {
  return {
    isAxiosError: true,
    message: `Request failed with status code ${status}`,
    response: { status, data, headers: {} },
  }
}

describe('normalizeApiError', () => {
  it('keeps the backend error envelope', () => {
    const error = normalizeApiError(
      axiosError(403, {
        detail: {
          code: 'PASSWORD_CHANGE_REQUIRED',
          message: '首次登录需先修改密码',
          request_id: 'req-1',
        },
      }),
    )

    expect(error.status).toBe(403)
    expect(error.code).toBe('PASSWORD_CHANGE_REQUIRED')
    expect(error.message).toBe('首次登录需先修改密码')
    expect(error.requestId).toBe('req-1')
  })

  it('turns a proxy 413 into the upload-size message', () => {
    const error = normalizeApiError(axiosError(413, '<html>413 Request Entity Too Large</html>'))

    expect(error.status).toBe(413)
    expect(error.code).toBe('UPLOAD_TOO_LARGE')
    expect(error.message).toContain('图片太大')
  })

  it('falls back to a stable code and message without a response', () => {
    const error = normalizeApiError({ isAxiosError: true, message: 'Network Error' })

    expect(error.status).toBe(0)
    expect(error.code).toBe('NETWORK_ERROR')
  })
})
