import { screen } from '@testing-library/react'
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

const VALID_PASSWORD = 'long-enough-pw'

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  })
}

type UserSession = ReturnType<typeof userEvent.setup>

async function fillRegistration(user: UserSession): Promise<void> {
  await user.type(await screen.findByLabelText('Display name'), 'Ada Lovelace')
  await user.type(screen.getByLabelText('Email'), 'ada@example.com')
  await user.type(screen.getByLabelText('Password'), VALID_PASSWORD)
}

async function submitRegistration(user: UserSession): Promise<void> {
  await user.click(screen.getByRole('button', { name: 'Create account' }))
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('RegisterPage', () => {
  it('registers and returns to the preserved location', async () => {
    fetchMock.mockResolvedValue(jsonResponse(201, TEST_USER))
    const user = userEvent.setup()
    renderApp([{ pathname: '/register', state: { from: { pathname: '/tasks', search: '', hash: '' } } }])

    await fillRegistration(user)
    await submitRegistration(user)

    expect(await screen.findByRole('heading', { name: 'Tasks' })).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/v1/auth/register')
    expect(init?.method).toBe('POST')
    expect(init?.body).toBe(
      JSON.stringify({ displayName: 'Ada Lovelace', email: 'ada@example.com', password: VALID_PASSWORD }),
    )
  })

  it('validates all three fields locally before any request', async () => {
    const user = userEvent.setup()
    renderApp(['/register'])

    await submitRegistration(user)

    expect(fetchMock).not.toHaveBeenCalled()
    expect(screen.getByText('Enter your display name.')).toBeTruthy()
    expect(screen.getByText('Enter your email address.')).toBeTruthy()
    expect(screen.getByText('Enter your password.')).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByLabelText('Display name'))
  })

  it('shows a useful message when the email already exists (409)', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(409, { error: { message: 'An account with this email already exists' } }),
    )
    const user = userEvent.setup()
    renderApp(['/register'])

    await fillRegistration(user)
    await submitRegistration(user)

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('An account with this email already exists')
    const retryButton = screen.getByRole('button', { name: 'Create account' }) as HTMLButtonElement
    expect(retryButton.disabled).toBe(false)
  })

  it('shows a field-level message and focuses the field for a 400 response', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(400, {
        error: {
          message: 'Invalid request',
          details: [{ path: 'displayName', message: 'Display name must not contain control characters' }],
        },
      }),
    )
    const user = userEvent.setup()
    renderApp(['/register'])

    await fillRegistration(user)
    await submitRegistration(user)

    expect(await screen.findByText('Display name must not contain control characters')).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByLabelText('Display name'))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('disables the button, shows progress, and blocks duplicate submissions', async () => {
    let resolveRegister: (response: Response) => void = () => {
      throw new Error('register promise was not captured')
    }
    fetchMock.mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveRegister = resolve
        }),
    )
    const user = userEvent.setup()
    renderApp(['/register'])

    await fillRegistration(user)
    await submitRegistration(user)

    const pendingButton = screen.getByRole('button', { name: 'Creating account…' }) as HTMLButtonElement
    expect(pendingButton.disabled).toBe(true)

    await user.click(pendingButton)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    resolveRegister(jsonResponse(201, TEST_USER))
    expect(await screen.findByRole('heading', { name: 'Overview' })).toBeTruthy()
  })

  it('redirects an authenticated visitor away from /register', async () => {
    renderApp(['/register'], { user: TEST_USER })

    expect(await screen.findByRole('heading', { name: 'Overview' })).toBeTruthy()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('links to sign-in and navigates there', async () => {
    const user = userEvent.setup()
    renderApp(['/register'])

    await user.click(await screen.findByRole('link', { name: 'Sign in' }))

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeTruthy()
  })

  it('offers Google sign-in as a full-page link to the backend start', () => {
    renderApp(['/register'])

    const googleLink = screen.getByRole('link', { name: 'Continue with Google' })
    expect(googleLink.getAttribute('href')).toBe('/api/v1/auth/google')
    expect(googleLink.closest('form')).toBeNull()
  })
})
