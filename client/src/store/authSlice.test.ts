// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configureStore } from '@reduxjs/toolkit'
import { authReducer, login, logout, register, restoreSession } from './authSlice.ts'
import { store as appStore } from './index.ts'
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

function makeStore() {
  return configureStore({ reducer: { auth: authReducer } })
}

let store: ReturnType<typeof makeStore>

/** Signs in through the real thunk so logout tests start with a known user. */
async function seedUser(): Promise<void> {
  fetchMock.mockResolvedValueOnce(jsonResponse(200, user))
  await store.dispatch(login({ email: user.email, password: 'correct horse battery staple' }))
  expect(store.getState().auth.user).toEqual(user)
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  store = makeStore()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('store wiring', () => {
  it('includes the auth slice with its initial state', () => {
    expect(appStore.getState()).toEqual({ auth: { user: null, restoreStatus: 'idle' } })
  })

  it('auth state exposes only user and restoreStatus keys', () => {
    expect(Object.keys(appStore.getState().auth).sort()).toEqual(['restoreStatus', 'user'])
  })
})

describe('restoreSession', () => {
  it('stores the user on 200 and marks the restore succeeded', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, user))

    const result = await store.dispatch(restoreSession())

    expect(restoreSession.fulfilled.match(result)).toBe(true)
    expect(store.getState().auth).toEqual({ user, restoreStatus: 'succeeded' })
    const [url] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/v1/auth/me')
  })

  it('treats 401 as a normal signed-out outcome, not a failure (D4)', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(401, { error: { message: 'Authentication required' } }),
    )

    const result = await store.dispatch(restoreSession())

    expect(restoreSession.fulfilled.match(result)).toBe(true)
    expect(store.getState().auth).toEqual({ user: null, restoreStatus: 'succeeded' })
  })

  it('marks the restore failed on a network error and keeps the payload status-less (D4)', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))

    const result = await store.dispatch(restoreSession())

    expect(restoreSession.rejected.match(result)).toBe(true)
    if (restoreSession.rejected.match(result)) {
      expect(result.payload?.status).toBeUndefined()
      expect(result.payload?.message).toBe('Failed to fetch')
    }
    expect(store.getState().auth).toEqual({ user: null, restoreStatus: 'failed' })
  })

  it('marks the restore failed on a 500 and carries the HTTP status', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(500, { error: { message: 'Internal Server Error' } }),
    )

    const result = await store.dispatch(restoreSession())

    expect(restoreSession.rejected.match(result)).toBe(true)
    if (restoreSession.rejected.match(result)) {
      expect(result.payload?.status).toBe(500)
    }
    expect(store.getState().auth).toEqual({ user: null, restoreStatus: 'failed' })
  })

  it('performs only one restore at a time (single-flight guard)', async () => {
    let resolveMe: (response: Response) => void = () => {
      throw new Error('me() request was never started')
    }
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolveMe = resolve
        }),
    )

    const first = store.dispatch(restoreSession())
    const second = await store.dispatch(restoreSession())

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(second).toMatchObject({ meta: { condition: true } })

    resolveMe(jsonResponse(200, user))
    await first
    expect(store.getState().auth).toEqual({ user, restoreStatus: 'succeeded' })
  })

  it('allows a new attempt after a failed restore (Retry)', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await store.dispatch(restoreSession())
    expect(store.getState().auth.restoreStatus).toBe('failed')

    fetchMock.mockResolvedValueOnce(jsonResponse(200, user))
    const result = await store.dispatch(restoreSession())

    expect(restoreSession.fulfilled.match(result)).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(store.getState().auth).toEqual({ user, restoreStatus: 'succeeded' })
  })

  it('does not start another restore once one has succeeded', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, user))
    await store.dispatch(restoreSession())

    const again = await store.dispatch(restoreSession())

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(again).toMatchObject({ meta: { condition: true } })
    expect(store.getState().auth).toEqual({ user, restoreStatus: 'succeeded' })
  })
})

describe('login', () => {
  it('stores the user and never the password', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, user))

    const result = await store.dispatch(
      login({ email: user.email, password: 'correct horse battery staple' }),
    )

    expect(login.fulfilled.match(result)).toBe(true)
    expect(store.getState().auth.user).toEqual(user)
    expect(JSON.stringify(store.getState())).not.toContain('correct horse battery staple')
    expect(Object.keys(store.getState().auth).sort()).toEqual(['restoreStatus', 'user'])
  })

  it('rejects 401 with the server message and no user stored', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(401, { error: { message: 'Invalid email or password' } }),
    )

    const result = await store.dispatch(
      login({ email: user.email, password: 'wrong password' }),
    )

    expect(login.rejected.match(result)).toBe(true)
    if (login.rejected.match(result)) {
      expect(result.payload).toMatchObject({
        status: 401,
        message: 'Invalid email or password',
      })
    }
    expect(store.getState().auth.user).toBeNull()
  })

  it('rejects 400 with field details for the form', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(400, {
        error: {
          message: 'Invalid request',
          details: [{ path: 'email', message: 'Email is required' }],
        },
      }),
    )

    const result = await store.dispatch(login({ email: '', password: '' }))

    expect(login.rejected.match(result)).toBe(true)
    if (login.rejected.match(result)) {
      expect(result.payload).toMatchObject({ status: 400, message: 'Invalid request' })
      expect(result.payload?.details).toEqual([
        { path: 'email', message: 'Email is required' },
      ])
    }
    expect(store.getState().auth.user).toBeNull()
  })

  it('rejects network failures with no status so callers can tell them apart', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))

    const result = await store.dispatch(
      login({ email: user.email, password: 'pw' }),
    )

    expect(login.rejected.match(result)).toBe(true)
    if (login.rejected.match(result)) {
      expect(result.payload?.status).toBeUndefined()
      expect(result.payload?.message).toBe('Failed to fetch')
    }
    expect(store.getState().auth.user).toBeNull()
  })
})

describe('register', () => {
  it('stores the user on success', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(201, user))

    const result = await store.dispatch(
      register({
        displayName: user.displayName,
        email: user.email,
        password: 'correct horse battery staple',
      }),
    )

    expect(register.fulfilled.match(result)).toBe(true)
    expect(store.getState().auth.user).toEqual(user)
  })

  it('rejects 409 with the server message', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(409, {
        error: { message: 'An account with this email already exists' },
      }),
    )

    const result = await store.dispatch(
      register({ displayName: 'Ada', email: user.email, password: 'pw' }),
    )

    expect(register.rejected.match(result)).toBe(true)
    if (register.rejected.match(result)) {
      expect(result.payload).toMatchObject({
        status: 409,
        message: 'An account with this email already exists',
      })
    }
    expect(store.getState().auth.user).toBeNull()
  })
})

describe('logout (D5)', () => {
  it('clears the user on 204', async () => {
    await seedUser()
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }))

    const result = await store.dispatch(logout())

    expect(logout.fulfilled.match(result)).toBe(true)
    expect(store.getState().auth.user).toBeNull()
  })

  it('clears the user on 401 (session already gone server-side)', async () => {
    await seedUser()
    fetchMock.mockResolvedValueOnce(
      jsonResponse(401, { error: { message: 'Authentication required' } }),
    )

    const result = await store.dispatch(logout())

    expect(logout.rejected.match(result)).toBe(true)
    if (logout.rejected.match(result)) {
      expect(result.payload?.status).toBe(401)
    }
    expect(store.getState().auth.user).toBeNull()
  })

  it('clears the user on 403 (CSRF rejected — session state is unreliable)', async () => {
    await seedUser()
    fetchMock.mockResolvedValueOnce(
      jsonResponse(403, { error: { message: 'CSRF token missing or invalid' } }),
    )

    const result = await store.dispatch(logout())

    expect(logout.rejected.match(result)).toBe(true)
    expect(store.getState().auth.user).toBeNull()
  })

  it('KEEPS the user on a network failure and reports a status-less error', async () => {
    await seedUser()
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))

    const result = await store.dispatch(logout())

    expect(logout.rejected.match(result)).toBe(true)
    if (logout.rejected.match(result)) {
      expect(result.payload?.status).toBeUndefined()
      expect(result.payload?.message).toBe('Failed to fetch')
    }
    expect(store.getState().auth.user).toEqual(user)
  })

  it('KEEPS the user on a 500 and carries the HTTP status', async () => {
    await seedUser()
    fetchMock.mockResolvedValueOnce(
      jsonResponse(500, { error: { message: 'Internal Server Error' } }),
    )

    const result = await store.dispatch(logout())

    expect(logout.rejected.match(result)).toBe(true)
    if (logout.rejected.match(result)) {
      expect(result.payload?.status).toBe(500)
    }
    expect(store.getState().auth.user).toEqual(user)
  })
})
