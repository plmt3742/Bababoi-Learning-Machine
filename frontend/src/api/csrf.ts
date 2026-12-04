export const CSRF_COOKIE_NAME = 'bababoi_csrf'
export const CSRF_HEADER = 'X-CSRF-Token'

const UNSAFE_METHODS = new Set(['post', 'put', 'patch', 'delete'])

export function getCsrfToken(): string {
  if (typeof document === 'undefined') return ''
  const prefix = `${CSRF_COOKIE_NAME}=`
  const entry = document.cookie.split('; ').find((item) => item.startsWith(prefix))
  return entry ? decodeURIComponent(entry.slice(prefix.length)) : ''
}

export function needsCsrf(method: string | undefined): boolean {
  return UNSAFE_METHODS.has((method ?? 'get').toLowerCase())
}
