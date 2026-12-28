import type { ValidationErrorDetail } from '../types/auth.ts'

/**
 * Thin fetch wrapper shared by every API service (docs/ARCHITECTURE.md §6).
 *
 * Responsibilities:
 * - Prefix relative paths with the API base (`/api/v1`) so requests stay
 *   same-origin behind the Vite development proxy (ADR-011 / D1).
 * - Send the session cookie (`credentials: 'include'`) — authentication is
 *   server-side only; nothing auth-related is stored in JS.
 * - Attach `X-CSRF-Token` from the readable CSRF cookie on unsafe methods
 *   (double-submit pattern, M2.3). The server remains the authority: if the
 *   cookie is missing we still send the request and let the server reject it.
 * - Merge any caller-supplied `options.headers` (e.g. the XHR marker the
 *   Google link start reads, M4.4) — after which the Content-Type and CSRF
 *   headers are (re-)applied, so a caller can never drop them.
 * - Convert non-2xx responses into `ApiError` carrying the server envelope
 *   (`{ error: { message, details? } }`), falling back to a generic message
 *   when the body is not JSON (e.g. a proxy error page).
 */

/** Base path for every API request; the Vite proxy forwards `/api` in development. */
const API_BASE = '/api/v1'

/** Cookie the backend mirrors the session CSRF token into (readable by design, M2.3). */
const CSRF_COOKIE_NAME = 'taskflow.csrf'

/** Methods that require the X-CSRF-Token header. */
const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

/**
 * Error carrying the HTTP status, when present field-level details from the
 * envelope, and the Retry-After hint (in whole seconds) on rate-limited 429s.
 */
export class ApiError extends Error {
  readonly status: number
  readonly details: ValidationErrorDetail[] | undefined
  /** Retry-After hint in whole seconds (429 responses), when the server sent one. */
  readonly retryAfter: number | undefined

  constructor(status: number, message: string, details?: ValidationErrorDetail[], retryAfter?: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.details = details
    this.retryAfter = retryAfter
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  body?: unknown
  /** Extra headers for this request; the built-ins below stay authoritative on conflict. */
  headers?: Record<string, string>
}

/** Reads the CSRF token from the readable `taskflow.csrf` cookie, if present. */
function readCsrfToken(): string | null {
  const cookie = document.cookie
    .split('; ')
    .find((part) => part.startsWith(`${CSRF_COOKIE_NAME}=`))
  if (cookie === undefined) return null
  return cookie.slice(CSRF_COOKIE_NAME.length + 1)
}

/** Narrows an unknown response body to the server's error envelope shape. */
function isErrorEnvelope(value: unknown): value is { error: { message: string; details?: ValidationErrorDetail[] } } {
  if (typeof value !== 'object' || value === null || !('error' in value)) return false
  const error = (value as { error: unknown }).error
  if (typeof error !== 'object' || error === null || !('message' in error)) return false
  if (typeof (error as { message: unknown }).message !== 'string') return false
  if ('details' in error && (error as { details: unknown }).details !== undefined) {
    if (!Array.isArray((error as { details: unknown }).details)) return false
  }
  return true
}

/**
 * Parses the Retry-After header the rate limiter sends with 429s — whole
 * seconds (server rate-limit.ts). Anything else (missing, empty, an
 * HTTP-date value) is ignored and stays undefined.
 */
function readRetryAfter(response: Response): number | undefined {
  const header = response.headers.get('Retry-After')
  if (header === null || header.trim() === '') return undefined
  const seconds = Number(header)
  return Number.isInteger(seconds) && seconds >= 0 ? seconds : undefined
}

/** Builds an ApiError from a non-2xx response, tolerating non-JSON bodies. */
async function toApiError(response: Response): Promise<ApiError> {
  const retryAfter = readRetryAfter(response)
  try {
    const body: unknown = await response.json()
    if (isErrorEnvelope(body)) {
      return new ApiError(response.status, body.error.message, body.error.details, retryAfter)
    }
  } catch {
    // Error body wasn't JSON (proxy/HTML error page) — fall through to the generic message.
  }
  return new ApiError(response.status, `Request failed with status ${response.status}`, undefined, retryAfter)
}

/**
 * Performs an API request and returns the parsed JSON body.
 *
 * - 204 responses resolve to `undefined`.
 * - Non-2xx responses reject with `ApiError`.
 * - Network failures (offline, DNS, CORS) reject with the original fetch error,
 *   never an ApiError, so callers can tell "the server said no" apart from
 *   "the request never arrived".
 */
export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? 'GET'
  // Caller headers first; the built-ins below overwrite on conflict so no
  // request can mislabel its body or arrive without the CSRF token.
  const headers: Record<string, string> = { ...options.headers }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  if (UNSAFE_METHODS.has(method)) {
    const token = readCsrfToken()
    if (token !== null) {
      headers['X-CSRF-Token'] = token
    }
  }

  const response = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    credentials: 'include',
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  })

  if (!response.ok) {
    throw await toApiError(response)
  }
  if (response.status === 204) {
    return undefined as T
  }
  return (await response.json()) as T
}
