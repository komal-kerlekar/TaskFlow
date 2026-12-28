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

const VALID_PASSWORD = 'correct-horse-9'

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  })
}

type UserSession = ReturnType<typeof userEvent.setup>

async function fillCredentials(user: UserSession): Promise<void> {
  await user.type(await screen.findByLabelText('Email'), 'ada@example.com')
  await user.type(screen.getByLabelText('Password'), VALID_PASSWORD)
}

async function submitSignIn(user: UserSession): Promise<void> {
  await user.click(screen.getByRole('button', { name: 'Sign in' }))
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('LoginPage', () => {
  it('signs in and returns to the page that required authentication', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, TEST_USER))
    const user = userEvent.setup()
    renderApp(['/projects'])

    await fillCredentials(user)
    await submitSignIn(user)

    expect(await screen.findByRole('heading', { name: 'Projects' })).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/v1/auth/login')
    expect(init?.method).toBe('POST')
    expect(init?.credentials).toBe('include')
    expect(init?.body).toBe(JSON.stringify({ email: 'ada@example.com', password: VALID_PASSWORD }))
  })

  it('falls back to the overview when no location was preserved', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, TEST_USER))
    const user = userEvent.setup()
    renderApp(['/login'])

    await fillCredentials(user)
    await submitSignIn(user)

    expect(await screen.findByRole('heading', { name: 'Overview' })).toBeTruthy()
  })

  it('validates locally before any request and focuses the first invalid field', async () => {
    const user = userEvent.setup()
    renderApp(['/login'])

    await submitSignIn(user)

    expect(fetchMock).not.toHaveBeenCalled()
    expect(screen.getByText('Enter your email address.')).toBeTruthy()
    expect(screen.getByText('Enter your password.')).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByLabelText('Email'))
  })

  it('shows the generic server message when credentials are invalid (401)', async () => {
    fetchMock.mockResolvedValue(jsonResponse(401, { error: { message: 'Invalid email or password' } }))
    const user = userEvent.setup()
    const { store } = renderApp(['/login'])

    await fillCredentials(user)
    await submitSignIn(user)

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Invalid email or password')
    // Still on the sign-in page, ready for another attempt.
    const retryButton = screen.getByRole('button', { name: 'Sign in' }) as HTMLButtonElement
    expect(retryButton.disabled).toBe(false)
    // Nothing sensitive was persisted anywhere.
    expect(JSON.stringify(store.getState())).not.toContain(VALID_PASSWORD)
    expect(window.localStorage.length).toBe(0)
  })

  it('shows rate-limit feedback including the Retry-After wait (429)', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        429,
        { error: { message: 'Too many requests. Please try again later.' } },
        { 'Retry-After': '45' },
      ),
    )
    const user = userEvent.setup()
    renderApp(['/login'])

    await fillCredentials(user)
    await submitSignIn(user)

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Too many requests. Please try again later.')
    expect(alert.textContent).toContain('45 seconds')
  })

  it('shows a field-level message and focuses the field for a 400 response', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(400, {
        error: {
          message: 'Invalid request',
          details: [{ path: 'email', message: 'Invalid email address' }],
        },
      }),
    )
    const user = userEvent.setup()
    renderApp(['/login'])

    await fillCredentials(user)
    await submitSignIn(user)

    expect(await screen.findByText('Invalid email address')).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByLabelText('Email'))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('disables the button, shows progress, and blocks duplicate submissions', async () => {
    let resolveLogin: (response: Response) => void = () => {
      throw new Error('login promise was not captured')
    }
    fetchMock.mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveLogin = resolve
        }),
    )
    const user = userEvent.setup()
    renderApp(['/login'])

    await fillCredentials(user)
    await submitSignIn(user)

    const pendingButton = screen.getByRole('button', { name: 'Signing in…' }) as HTMLButtonElement
    expect(pendingButton.disabled).toBe(true)

    await user.click(pendingButton)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    resolveLogin(jsonResponse(200, TEST_USER))
    expect(await screen.findByRole('heading', { name: 'Overview' })).toBeTruthy()
  })

  it('shows a generic connection message when the request never arrives', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    const user = userEvent.setup()
    renderApp(['/login'])

    await fillCredentials(user)
    await submitSignIn(user)

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Check your connection')
  })

  it('redirects an authenticated visitor away from /login', async () => {
    renderApp(['/login'], { user: TEST_USER })

    expect(await screen.findByRole('heading', { name: 'Overview' })).toBeTruthy()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('links to registration and navigates there', async () => {
    const user = userEvent.setup()
    renderApp(['/login'])

    await user.click(await screen.findByRole('link', { name: 'Create account' }))

    expect(await screen.findByRole('heading', { name: 'Create account' })).toBeTruthy()
  })

  it('offers Google sign-in as a full-page link to the backend start', () => {
    renderApp(['/login'])

    const googleLink = screen.getByRole('link', { name: 'Continue with Google' })
    expect(googleLink.getAttribute('href')).toBe('/api/v1/auth/google')
    // It must leave the SPA: it is not a react-router link inside the form.
    expect(googleLink.closest('form')).toBeNull()
  })

  it('shows the OAuth failure message carried from / and consumes the parameters', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, TEST_USER))
    const user = userEvent.setup()
    // Signed-out visitors land on `/` with the fixed `?auth=` code; the
    // guard must carry it to this page so the message can show here.
    renderApp(['/?auth=google-cancelled'])

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Google sign-in was cancelled.')

    // The message was consumed once: a password sign-in must not replay
    // it from the preserved deep link.
    await fillCredentials(user)
    await submitSignIn(user)

    expect(await screen.findByRole('heading', { name: 'Overview' })).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('consumes the link success flag silently (no error banner on the sign-in page)', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, TEST_USER))
    const user = userEvent.setup()
    renderApp(['/?linked=1'])

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()

    await fillCredentials(user)
    await submitSignIn(user)

    expect(await screen.findByRole('heading', { name: 'Overview' })).toBeTruthy()
    expect(
      screen.queryByText('Your Google account has been linked. You can now sign in with Google.'),
    ).toBeNull()
  })

  it('ignores an unknown OAuth failure code', () => {
    renderApp(['/?auth=not-a-real-code'])

    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy()
  })
})
