// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, request } from './api.ts'

const fetchMock = vi.fn<(input: string | URL | Request, init?: RequestInit) => Promise<Response>>()

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  })
}

function setCsrfCookie(token: string): void {
  document.cookie = `taskflow.csrf=${token}; path=/`
}

function clearCsrfCookie(): void {
  document.cookie = 'taskflow.csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/'
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  clearCsrfCookie()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('request', () => {
  it('sends GET requests to the API base without a CSRF header', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { user: { _id: '1' } }))

    const result = await request<{ user: { _id: string } }>('/auth/me')

    expect(result).toEqual({ user: { _id: '1' } })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/v1/auth/me')
    expect(init?.method).toBe('GET')
    expect(init?.credentials).toBe('include')
    expect(init?.headers).toEqual({})
  })

  it('attaches X-CSRF-Token from the cookie on POST with a JSON body', async () => {
    setCsrfCookie('abc123')
    fetchMock.mockResolvedValue(jsonResponse(200, { ok: true }))

    await request('/things', { method: 'POST', body: { name: 'x' } })

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/v1/things')
    expect(init?.method).toBe('POST')
    expect(init?.headers).toEqual({
      'Content-Type': 'application/json',
      'X-CSRF-Token': 'abc123',
    })
    expect(init?.body).toBe('{"name":"x"}')
  })

  it.each(['PUT', 'PATCH', 'DELETE'] as const)(
    'attaches X-CSRF-Token on %s',
    async (method) => {
      setCsrfCookie('abc123')
      fetchMock.mockResolvedValue(jsonResponse(200, { ok: true }))

      await request('/things', { method })

      const [, init] = fetchMock.mock.calls[0]
      expect(init?.headers).toEqual({ 'X-CSRF-Token': 'abc123' })
    },
  )

  it('still sends unsafe requests without a cookie so the server stays the authority', async () => {
    fetchMock.mockResolvedValue(jsonResponse(403, { error: { message: 'CSRF token missing' } }))

    const error = await request('/auth/login', { method: 'POST', body: {} }).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(ApiError)
    const [, init] = fetchMock.mock.calls[0]
    expect(init?.headers).toEqual({ 'Content-Type': 'application/json' })
  })

  it('resolves to undefined for 204 responses', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }))

    const result = await request('/auth/logout', { method: 'POST' })

    expect(result).toBeUndefined()
  })

  it('throws ApiError with status, message and details from a 400 envelope', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(400, {
        error: {
          message: 'Invalid request',
          details: [{ path: 'email', message: 'Email is required' }],
        },
      }),
    )

    const error = await request('/auth/register', { method: 'POST', body: {} }).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(ApiError)
    const apiError = error as ApiError
    expect(apiError.status).toBe(400)
    expect(apiError.message).toBe('Invalid request')
    expect(apiError.details).toEqual([{ path: 'email', message: 'Email is required' }])
  })

  it('throws ApiError for 401 responses without details', async () => {
    fetchMock.mockResolvedValue(jsonResponse(401, { error: { message: 'Authentication required' } }))

    const error = await request('/auth/me').catch((e: unknown) => e)

    expect(error).toBeInstanceOf(ApiError)
    const apiError = error as ApiError
    expect(apiError.status).toBe(401)
    expect(apiError.message).toBe('Authentication required')
    expect(apiError.details).toBeUndefined()
  })

  it('falls back to a generic message when the error body is not JSON', async () => {
    fetchMock.mockResolvedValue(new Response('<html>Bad Gateway</html>', { status: 502 }))

    const error = await request('/auth/me').catch((e: unknown) => e)

    expect(error).toBeInstanceOf(ApiError)
    const apiError = error as ApiError
    expect(apiError.status).toBe(502)
    expect(apiError.message).toBe('Request failed with status 502')
  })

  it('propagates network failures without wrapping them in ApiError', async () => {
    const networkError = new TypeError('Failed to fetch')
    fetchMock.mockRejectedValue(networkError)

    const error = await request('/auth/me').catch((e: unknown) => e)

    expect(error).toBe(networkError)
    expect(error).not.toBeInstanceOf(ApiError)
  })

  it('captures Retry-After in whole seconds on 429 responses', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        429,
        { error: { message: 'Too many requests. Please try again later.' } },
        { 'Retry-After': '45' },
      ),
    )

    const error = await request('/auth/login', { method: 'POST', body: {} }).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(ApiError)
    const apiError = error as ApiError
    expect(apiError.status).toBe(429)
    expect(apiError.retryAfter).toBe(45)
  })

  it('leaves retryAfter undefined when the Retry-After header is missing or malformed', async () => {
    fetchMock.mockResolvedValue(jsonResponse(429, { error: { message: 'Too many requests' } }))

    const missing = await request('/auth/login', { method: 'POST', body: {} }).catch((e: unknown) => e)
    expect((missing as ApiError).retryAfter).toBeUndefined()

    fetchMock.mockResolvedValue(
      new Response('slow down', {
        status: 429,
        headers: { 'Retry-After': 'Wed, 21 Oct 2026 07:28:00 GMT' },
      }),
    )

    const httpDate = await request('/auth/login', { method: 'POST', body: {} }).catch((e: unknown) => e)
    expect((httpDate as ApiError).retryAfter).toBeUndefined()
  })

  it('parses Retry-After even when the error body is not JSON', async () => {
    fetchMock.mockResolvedValue(
      new Response('Too many requests', { status: 429, headers: { 'Retry-After': '12' } }),
    )

    const error = await request('/auth/login', { method: 'POST', body: {} }).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(ApiError)
    const apiError = error as ApiError
    expect(apiError.message).toBe('Request failed with status 429')
    expect(apiError.retryAfter).toBe(12)
  })

  it('merges caller-supplied headers with the built-in ones', async () => {
    setCsrfCookie('abc123')
    fetchMock.mockResolvedValue(jsonResponse(200, { authorizationUrl: 'https://example.test' }))

    await request('/auth/google/link', {
      method: 'POST',
      body: { password: 'x' },
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
    })

    const [, init] = fetchMock.mock.calls[0]
    expect(init?.headers).toEqual({
      'Content-Type': 'application/json',
      'X-CSRF-Token': 'abc123',
      'X-Requested-With': 'XMLHttpRequest',
    })
  })

  it('keeps the built-in headers authoritative over conflicting caller headers', async () => {
    setCsrfCookie('abc123')
    fetchMock.mockResolvedValue(jsonResponse(200, { ok: true }))

    await request('/things', {
      method: 'POST',
      body: {},
      headers: { 'Content-Type': 'text/plain', 'X-CSRF-Token': 'caller-token' },
    })

    const [, init] = fetchMock.mock.calls[0]
    expect(init?.headers).toEqual({
      'Content-Type': 'application/json',
      'X-CSRF-Token': 'abc123',
    })
  })
})
