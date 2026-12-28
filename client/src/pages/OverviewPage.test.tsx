import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderApp } from '../test/renderApp.tsx'
import { LINKED_MESSAGE } from './oauthResult.ts'
import type { SafeUser } from '../types/auth.ts'

/**
 * The fixed OAuth landing (Milestone 4.4): signed-in visitors return to
 * `/` with either `?linked=1` (link success) or one of the five fixed
 * `?auth=` failure codes. The overview — the landing page — shows the
 * message once and consumes the parameters.
 */
const TEST_USER: SafeUser = {
  _id: 'u1',
  displayName: 'Ada Lovelace',
  email: 'ada@example.com',
  provider: 'local',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

describe('OverviewPage', () => {
  it('announces the link success message for ?linked=1', async () => {
    renderApp(['/?linked=1'], { user: TEST_USER })

    // Found by text: the UI-foundations demo Spinner also uses role="status".
    const status = await screen.findByText(LINKED_MESSAGE)
    expect(status.getAttribute('role')).toBe('status')
  })

  it('shows the fixed failure message for ?auth=google-conflict', async () => {
    renderApp(['/?auth=google-conflict'], { user: TEST_USER })

    const alert = await screen.findByText(
      'This Google account is already associated with a different TaskFlow account.',
    )
    expect(alert.getAttribute('role')).toBe('alert')
  })

  it('shows no banner when the landing carries no OAuth parameters', () => {
    renderApp(['/'], { user: TEST_USER })

    expect(screen.queryByText(LINKED_MESSAGE)).toBeNull()
    expect(
      screen.queryByText(
        'This Google account is already associated with a different TaskFlow account.',
      ),
    ).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
