import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderApp } from '../test/renderApp.tsx'
import type { SafeUser } from '../types/auth.ts'

const fetchMock = vi.fn<(input: string | URL | Request, init?: RequestInit) => Promise<Response>>()

const TEST_USER: SafeUser = {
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

describe('Sidebar identity', () => {
  it("shows the signed-in user's identity from Redux", () => {
    renderApp(['/'], { user: TEST_USER })

    expect(screen.getByText('Ada Lovelace')).toBeTruthy()
    expect(screen.getByText('ada@example.com')).toBeTruthy()
    expect(screen.getByText('AL')).toBeTruthy()
  })

  it('keeps identity and sign-out available in the mobile drawer', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }))
    const user = userEvent.setup()
    renderApp(['/'], { user: TEST_USER })

    await user.click(screen.getByRole('button', { name: 'Open navigation' }))
    const dialog = await screen.findByRole('dialog', { name: 'Navigation' })

    expect(within(dialog).getByText('Ada Lovelace')).toBeTruthy()
    expect(within(dialog).getByText('ada@example.com')).toBeTruthy()

    await user.click(within(dialog).getByRole('button', { name: 'Sign out' }))

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('closes the mobile drawer with Escape', async () => {
    const user = userEvent.setup()
    renderApp(['/'], { user: TEST_USER })

    await user.click(screen.getByRole('button', { name: 'Open navigation' }))
    expect(await screen.findByRole('dialog', { name: 'Navigation' })).toBeTruthy()

    await user.keyboard('{Escape}')

    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('Sidebar logout', () => {
  it('signs out successfully and lands on the login page', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }))
    const user = userEvent.setup()
    const { store } = renderApp(['/'], { user: TEST_USER })

    await user.click(screen.getByRole('button', { name: 'Sign out' }))

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeTruthy()
    expect(store.getState().auth.user).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/v1/auth/logout')
    expect(init?.method).toBe('POST')
  })

  it('treats 401 as an already-expired session: clear and redirect, no error', async () => {
    fetchMock.mockResolvedValue(jsonResponse(401, { error: { message: 'Authentication required' } }))
    const user = userEvent.setup()
    const { store } = renderApp(['/'], { user: TEST_USER })

    await user.click(screen.getByRole('button', { name: 'Sign out' }))

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeTruthy()
    expect(store.getState().auth.user).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('treats 403 like 401: session unusable, clear and redirect, no error', async () => {
    fetchMock.mockResolvedValue(jsonResponse(403, { error: { message: 'CSRF token missing or invalid' } }))
    const user = userEvent.setup()
    const { store } = renderApp(['/'], { user: TEST_USER })

    await user.click(screen.getByRole('button', { name: 'Sign out' }))

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeTruthy()
    expect(store.getState().auth.user).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('keeps the user signed in on a network failure and shows an error', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    const user = userEvent.setup()
    const { store } = renderApp(['/'], { user: TEST_USER })

    await user.click(screen.getByRole('button', { name: 'Sign out' }))

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Check your connection')
    // Still on the app — session unknown, so D5 keeps the user (Phase 2 test).
    expect(screen.getByRole('heading', { name: 'Overview' })).toBeTruthy()
    expect(store.getState().auth.user).toEqual(TEST_USER)
    // Ready for another attempt.
    const button = screen.getByRole('button', { name: 'Sign out' }) as HTMLButtonElement
    expect(button.disabled).toBe(false)
  })

  it('keeps the user signed in on a 5xx and shows a client-safe message', async () => {
    fetchMock.mockResolvedValue(jsonResponse(500, { error: { message: 'Internal server error' } }))
    const user = userEvent.setup()
    const { store } = renderApp(['/'], { user: TEST_USER })

    await user.click(screen.getByRole('button', { name: 'Sign out' }))

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Something went wrong. Please try again.')
    // The server's 5xx body is not user-facing — it must not leak through.
    expect(alert.textContent).not.toContain('Internal server error')
    expect(screen.getByRole('heading', { name: 'Overview' })).toBeTruthy()
    expect(store.getState().auth.user).toEqual(TEST_USER)
  })

  it('disables the button, shows progress, and blocks duplicate sign-outs', async () => {
    let resolveLogout: (response: Response) => void = () => {
      throw new Error('logout promise was not captured')
    }
    fetchMock.mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveLogout = resolve
        }),
    )
    const user = userEvent.setup()
    renderApp(['/'], { user: TEST_USER })

    await user.click(screen.getByRole('button', { name: 'Sign out' }))

    const pendingButton = screen.getByRole('button', { name: 'Signing out…' }) as HTMLButtonElement
    expect(pendingButton.disabled).toBe(true)

    await user.click(pendingButton)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    resolveLogout(new Response(null, { status: 204 }))
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeTruthy()
  })
})
