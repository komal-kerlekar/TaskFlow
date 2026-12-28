import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderApp } from '../test/renderApp.tsx'
import { ApiError } from '../services/api.ts'
import { navigateAway } from '../services/navigate.ts'
import { startGoogleLink } from '../services/authApi.ts'
import type { SafeUser } from '../types/auth.ts'

/**
 * Google account linking card (Milestone 4.4): the linked state comes from
 * `SafeUser.googleId`, the link flow asks for the current password, and a
 * successful start performs a full-page navigation to Google — never a
 * client-side route change.
 */
vi.mock('../services/navigate.ts')
vi.mock('../services/authApi.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/authApi.ts')>()),
  startGoogleLink: vi.fn(),
}))

const startGoogleLinkMock = vi.mocked(startGoogleLink)
const navigateAwayMock = vi.mocked(navigateAway)

const TEST_USER: SafeUser = {
  _id: 'u1',
  displayName: 'Ada Lovelace',
  email: 'ada@example.com',
  provider: 'local',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

const LINKED_USER: SafeUser = { ...TEST_USER, googleId: 'google-sub-fixture-001' }

const AUTHORIZATION_URL = 'https://accounts.google.com/o/oauth2/v2/auth?state=abc'

beforeEach(() => {
  startGoogleLinkMock.mockReset()
  navigateAwayMock.mockReset()
})

/** Opens the link form and types the current password. */
async function openLinkForm(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await user.click(await screen.findByRole('button', { name: 'Link Google account' }))
  await user.type(await screen.findByLabelText('Confirm your password'), 'correct-horse-battery')
}

describe('SettingsPage — Google account card', () => {
  it('shows the linked state when the account already has a Google identity', async () => {
    renderApp(['/settings'], { user: LINKED_USER })

    expect(await screen.findByText('Linked')).toBeTruthy()
    expect(screen.getByText(/You can sign in with Google using ada@example.com/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Link Google account' })).toBeNull()
    expect(screen.queryByLabelText('Confirm your password')).toBeNull()
  })

  it('reveals a password confirmation form when linking starts', async () => {
    const user = userEvent.setup()
    renderApp(['/settings'], { user: TEST_USER })

    await user.click(await screen.findByRole('button', { name: 'Link Google account' }))

    expect(await screen.findByLabelText('Confirm your password')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Link account' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy()
    // The password field takes focus so the flow can continue by keyboard.
    expect(document.activeElement).toBe(screen.getByLabelText('Confirm your password'))
  })

  it('requires a password locally before contacting the server', async () => {
    const user = userEvent.setup()
    renderApp(['/settings'], { user: TEST_USER })

    await user.click(await screen.findByRole('button', { name: 'Link Google account' }))
    await user.click(await screen.findByRole('button', { name: 'Link account' }))

    expect(await screen.findByText('Enter your password.')).toBeTruthy()
    expect(startGoogleLinkMock).not.toHaveBeenCalled()
    expect(navigateAwayMock).not.toHaveBeenCalled()
  })

  it('starts linking and navigates to Google on success', async () => {
    startGoogleLinkMock.mockResolvedValue({ authorizationUrl: AUTHORIZATION_URL })
    const user = userEvent.setup()
    renderApp(['/settings'], { user: TEST_USER })

    await openLinkForm(user)
    await user.click(await screen.findByRole('button', { name: 'Link account' }))

    await vi.waitFor(() => {
      expect(startGoogleLinkMock).toHaveBeenCalledWith('correct-horse-battery')
      expect(navigateAwayMock).toHaveBeenCalledWith(AUTHORIZATION_URL)
    })
  })

  it('shows the server message when the password is rejected', async () => {
    startGoogleLinkMock.mockRejectedValue(new ApiError(401, 'Invalid password'))
    const user = userEvent.setup()
    renderApp(['/settings'], { user: TEST_USER })

    await openLinkForm(user)
    await user.click(await screen.findByRole('button', { name: 'Link account' }))

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Invalid password')
    expect(navigateAwayMock).not.toHaveBeenCalled()
    // The form stays open so the password can be corrected.
    expect(screen.getByLabelText('Confirm your password')).toBeTruthy()
  })

  it('shows a connection message when the request never reaches the server', async () => {
    startGoogleLinkMock.mockRejectedValue(new TypeError('Failed to fetch'))
    const user = userEvent.setup()
    renderApp(['/settings'], { user: TEST_USER })

    await openLinkForm(user)
    await user.click(await screen.findByRole('button', { name: 'Link account' }))

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain("We couldn't reach TaskFlow. Check your connection and try again.")
    expect(navigateAwayMock).not.toHaveBeenCalled()
  })

  it('hides the form and clears the typed password on cancel', async () => {
    const user = userEvent.setup()
    renderApp(['/settings'], { user: TEST_USER })

    await openLinkForm(user)
    await user.click(await screen.findByRole('button', { name: 'Cancel' }))

    expect(screen.queryByLabelText('Confirm your password')).toBeNull()

    await user.click(await screen.findByRole('button', { name: 'Link Google account' }))
    const reopened = screen.getByLabelText('Confirm your password') as HTMLInputElement
    expect(reopened.value).toBe('')
  })
})
