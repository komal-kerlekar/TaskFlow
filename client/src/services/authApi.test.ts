// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { login, logout, me, register, startGoogleLink } from './authApi.ts'
import type { SafeUser } from '../types/auth.ts'

const fetchMock = vi.fn<(input: string | URL | Request, init?: RequestInit) => Promise<Response>>()

const user: SafeUser = {
  _id: 'u1',
  displayName: 'Ada Lovelace',
  email: 'ada@example.com',
  provider: 'local',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('authApi', () => {
  it('register posts the payload to /auth/register and returns the user', async () => {
    fetchMock.mockResolvedValue(jsonResponse(201, user))

    const result = await register({
      displayName: 'Ada Lovelace',
      email: 'ada@example.com',
      password: 'correct horse battery staple',
    })

    expect(result).toEqual(user)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/v1/auth/register')
    expect(init?.method).toBe('POST')
    expect(init?.body).toBe(
      JSON.stringify({
        displayName: 'Ada Lovelace',
        email: 'ada@example.com',
        password: 'correct horse battery staple',
      }),
    )
  })

  it('login posts credentials to /auth/login and returns the user', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, user))

    const result = await login({ email: 'ada@example.com', password: 'pw' })

    expect(result).toEqual(user)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/v1/auth/login')
    expect(init?.method).toBe('POST')
    expect(init?.body).toBe(JSON.stringify({ email: 'ada@example.com', password: 'pw' }))
  })

  it('logout posts to /auth/logout and resolves to undefined (204)', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }))

    const result = await logout()

    expect(result).toBeUndefined()
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/v1/auth/logout')
    expect(init?.method).toBe('POST')
    expect(init?.body).toBeUndefined()
  })

  it('me sends a GET to /auth/me and returns the user', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, user))

    const result = await me()

    expect(result).toEqual(user)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/v1/auth/me')
    expect(init?.method).toBe('GET')
  })

  it('propagates ApiError from the shared wrapper (401 on expired session)', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(401, { error: { message: 'Authentication required' } }),
    )

    const error = await me().catch((e: unknown) => e)

    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toBe('Authentication required')
    expect((error as { status?: number }).status).toBe(401)
  })

  it('startGoogleLink posts only the password with the XHR marker and CSRF header', async () => {
    document.cookie = 'taskflow.csrf=abc123; path=/'
    const authorizationUrl = 'https://accounts.google.com/o/oauth2/v2/auth?state=abc'
    fetchMock.mockResolvedValue(jsonResponse(200, { authorizationUrl }))

    const result = await startGoogleLink('correct-horse-battery')

    expect(result).toEqual({ authorizationUrl })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/v1/auth/google/link')
    expect(init?.method).toBe('POST')
    expect(init?.credentials).toBe('include')
    expect(init?.body).toBe(JSON.stringify({ password: 'correct-horse-battery' }))
    expect(init?.headers).toEqual({
      'Content-Type': 'application/json',
      'X-CSRF-Token': 'abc123',
      'X-Requested-With': 'XMLHttpRequest',
    })
  })

  it('startGoogleLink surfaces the server error envelope (409 already linked)', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(409, { error: { message: 'Account already linked' } }),
    )

    const error = await startGoogleLink('correct-horse-battery').catch((e: unknown) => e)

    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toBe('Account already linked')
    expect((error as { status?: number }).status).toBe(409)
  })
})
