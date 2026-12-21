import { screen, within } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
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

const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

async function openDrawer(user: UserEvent): Promise<HTMLElement> {
  await user.click(screen.getByRole('button', { name: 'Open navigation' }))
  return await screen.findByRole('dialog', { name: 'Navigation' })
}

describe('AppLayout drawer focus management', () => {
  it('moves focus to the close button when the drawer opens', async () => {
    const user = userEvent.setup()
    renderApp(['/'], { user: TEST_USER })

    const dialog = await openDrawer(user)

    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Close navigation' }))
  })

  it('keeps Tab and Shift+Tab inside the open drawer', async () => {
    const user = userEvent.setup()
    renderApp(['/'], { user: TEST_USER })

    const dialog = await openDrawer(user)
    const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE))
    // close button + four nav links + sign out
    expect(focusable.length).toBe(6)

    // Cycle well past both ends — focus must never leave the dialog.
    for (let i = 0; i < focusable.length + 2; i += 1) {
      await user.tab()
      expect(dialog.contains(document.activeElement)).toBe(true)
    }

    // Last element wraps forward to the first.
    const last = focusable[focusable.length - 1]
    last.focus()
    await user.tab()
    expect(document.activeElement).toBe(focusable[0])

    // First element wraps backward to the last with Shift+Tab.
    focusable[0].focus()
    await user.tab({ shift: true })
    expect(document.activeElement).toBe(last)
  })

  it('restores focus to the menu trigger after Escape', async () => {
    const user = userEvent.setup()
    renderApp(['/'], { user: TEST_USER })
    const trigger = screen.getByRole('button', { name: 'Open navigation' })

    await openDrawer(user)
    await user.keyboard('{Escape}')

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('restores focus to the menu trigger after a backdrop click', async () => {
    const user = userEvent.setup()
    renderApp(['/'], { user: TEST_USER })
    const trigger = screen.getByRole('button', { name: 'Open navigation' })

    const dialog = await openDrawer(user)
    // The drawer wrapper renders the backdrop first, then the dialog.
    const backdrop = dialog.previousElementSibling as HTMLElement | null
    expect(backdrop).not.toBeNull()
    await user.click(backdrop as HTMLElement)

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('restores focus to the menu trigger after navigating from the drawer', async () => {
    const user = userEvent.setup()
    renderApp(['/'], { user: TEST_USER })
    const trigger = screen.getByRole('button', { name: 'Open navigation' })

    const dialog = await openDrawer(user)
    await user.click(within(dialog).getByRole('link', { name: 'Settings' }))

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('restores focus to the menu trigger after the close button', async () => {
    const user = userEvent.setup()
    renderApp(['/'], { user: TEST_USER })
    const trigger = screen.getByRole('button', { name: 'Open navigation' })

    const dialog = await openDrawer(user)
    await user.click(within(dialog).getByRole('button', { name: 'Close navigation' }))

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('makes the background inert while the drawer is open and restores it on close', async () => {
    const user = userEvent.setup()
    renderApp(['/'], { user: TEST_USER })
    const trigger = screen.getByRole('button', { name: 'Open navigation' })

    // Closed: nothing is inert and aria-controls is omitted, because no
    // controlled element exists while the drawer is unmounted.
    expect(screen.getByRole('main').closest('[inert]')).toBeNull()
    expect(trigger.hasAttribute('aria-controls')).toBe(false)

    const dialog = await openDrawer(user)

    // Background regions are inert; the dialog itself is not.
    expect(screen.getByRole('main').closest('[inert]')).not.toBeNull()
    expect(screen.getByRole('link', { name: 'Skip to content' }).hasAttribute('inert')).toBe(true)
    expect(dialog.hasAttribute('inert')).toBe(false)

    // While open, aria-controls points at the mounted dialog.
    expect(trigger.getAttribute('aria-controls')).toBe('mobile-navigation')
    expect(dialog.id).toBe('mobile-navigation')

    // Closing removes the inert state and the aria-controls reference.
    await user.keyboard('{Escape}')
    expect(screen.getByRole('main').closest('[inert]')).toBeNull()
    expect(trigger.hasAttribute('aria-controls')).toBe(false)
  })
})
