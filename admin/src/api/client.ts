
export interface ApiErrorDetail {
  code?: string
  message?: string
  request_id?: string
}

interface ApiErrorBody {
  detail?: ApiErrorDetail | string
}

export class ApiError extends Error {
  readonly status: number
  readonly code: string | null
  readonly requestId: string | null

  constructor(message: string, status: number, code: string | null = null, requestId: string | null = null) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.requestId = requestId
  }
}

const API_BASE = '/api/v1'
const TOKEN_KEY = 'bababoi:admin-token'
const USER_KEY = 'bababoi:admin-user'
const REQUEST_TIMEOUT_MS = 20_000

export type QueryValue = string | number | boolean | undefined | null

export interface RequestOptions {
  query?: Record<string, QueryValue>
  redirectOnUnauthorized?: boolean
  timeoutMs?: number
}

export function getAdminToken(): string {
  return localStorage.getItem(TOKEN_KEY) ?? ''
}

export function clearAdminSession(): void {
  localStorage.removeItem(TOKEN_KEY)
  localStorage.removeItem(USER_KEY)
}

function adminLoginPath(): string {
  const base = import.meta.env.BASE_URL.replace(/\/+$/, '')
  return `${base}/login`
}

function isOnLoginPath(): boolean {
  const path = window.location.pathname.replace(/\/+$/, '')
  return path === adminLoginPath() || path.endsWith('/login')
}

function buildUrl(path: string, query?: Record<string, QueryValue>): string {
  const url = `${API_BASE}${path}`
  if (!query) return url
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue
    params.set(key, String(value))
  }
  const serialized = params.toString()
  return serialized ? `${url}?${serialized}` : url
}

function retryAfterHint(response: Response, message: string): string {
  if (response.status !== 429) return message
  const seconds = Number(response.headers.get('Retry-After'))
  const base = message || '请求过于频繁，请稍后再试'
  return Number.isFinite(seconds) && seconds > 0 ? `${base}（请在 ${Math.ceil(seconds)} 秒后重试）` : base
}

async function readError(response: Response): Promise<ApiError> {
  const body = (await response.json().catch(() => null)) as ApiErrorBody | null
  const detail = body?.detail
  let message = `请求失败（${response.status}）`
  let code: string | null = null
  let requestId: string | null = null
  if (detail && typeof detail === 'object') {
    if (typeof detail.message === 'string' && detail.message) message = detail.message
    if (typeof detail.code === 'string') code = detail.code
    if (typeof detail.request_id === 'string') requestId = detail.request_id
  } else if (typeof detail === 'string' && detail) {
    message = detail
  }
  return new ApiError(retryAfterHint(response, message), response.status, code, requestId)
}

export async function apiFetch(
  path: string,
  init: RequestInit = {},
  options: RequestOptions = {},
): Promise<Response> {
  // Inline build-time constants (not isDemoMode()) so Rollup can prove the
  // branch dead and drop the demo chunk in production: it carries credentials.
  if (import.meta.env.DEV && import.meta.env.VITE_ADMIN_DEMO === 'true') {
    const { handleDemoRequest } = await import('../mock/demo')
    const demoResponse = await handleDemoRequest(path, init, options)
    if (demoResponse) return demoResponse
  }

  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), options.timeoutMs ?? REQUEST_TIMEOUT_MS)
  const headers = new Headers(init.headers)
  if (!headers.has('Accept')) headers.set('Accept', 'application/json')
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  const token = getAdminToken()
  if (token) headers.set('Authorization', `Bearer ${token}`)

  let response: Response
  try {
    response = await fetch(buildUrl(path, options.query), { ...init, headers, signal: controller.signal })
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === 'AbortError') {
      throw new ApiError('请求超时，请稍后重试', 0)
    }
    throw new ApiError('网络请求失败，请检查后端服务是否已启动', 0)
  } finally {
    window.clearTimeout(timer)
  }

  if (response.status === 401 && options.redirectOnUnauthorized !== false) {
    clearAdminSession()
    if (!isOnLoginPath()) window.location.assign(adminLoginPath())
    throw new ApiError('登录已过期，请重新登录', 401)
  }
  if (!response.ok) throw await readError(response)
  return response
}

export async function apiRequest<T>(
  path: string,
  init: RequestInit = {},
  options: RequestOptions = {},
): Promise<T> {
  const response = await apiFetch(path, init, options)
  if (response.status === 204) return undefined as T
  return (await response.json()) as T
}

export interface FileResponse {
  blob: Blob
  /** Server's X-Total-Count (full match count before the row cap), when sent. */
  total: number | null
  /** Server's X-Truncated: the file only contains the first page of matches. */
  truncated: boolean
  /** Content-Disposition filename, when sent. */
  filename: string | null
}

function filenameFrom(header: string | null): string | null {
  if (!header) return null
  const match = /filename="?([^";]+)"?/.exec(header)
  return match?.[1] ?? null
}

export async function apiFile(path: string, options: RequestOptions = {}): Promise<FileResponse> {
  const response = await apiFetch(path, {}, options)
  const header = response.headers.get('X-Total-Count')
  const total = header === null ? null : Number(header)
  return {
    blob: await response.blob(),
    total: total !== null && Number.isFinite(total) ? total : null,
    truncated: response.headers.get('X-Truncated') === 'true',
    filename: filenameFrom(response.headers.get('Content-Disposition')),
  }
}
