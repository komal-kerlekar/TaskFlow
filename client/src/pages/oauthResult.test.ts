import { describe, expect, it } from 'vitest'
import { LINKED_MESSAGE, readOAuthResult } from './oauthResult.ts'

/**
 * The backend's fixed OAuth landing parameters (Milestones 4.2/4.3):
 * five `?auth=` failure codes and the `?linked=1` success flag. Unknown
 * or absent parameters must produce nothing — a crafted link must never
 * surface arbitrary text.
 */
describe('readOAuthResult', () => {
  it.each([
    ['google-invalid', "Google sign-in couldn't be completed. Please try again."],
    ['google-cancelled', 'Google sign-in was cancelled.'],
    ['google-failed', 'Something went wrong while signing in with Google. Please try again.'],
    [
      'google-conflict',
      'This Google account is already associated with a different TaskFlow account.',
    ],
    ['google-unverified', "Google couldn't verify this account's email address."],
  ])('maps the fixed code %s to its user-facing message', (code, message) => {
    expect(readOAuthResult(`?auth=${code}`)).toEqual({ kind: 'error', message })
  })

  it('recognizes the link success flag', () => {
    expect(readOAuthResult('?linked=1')).toEqual({ kind: 'linked', message: LINKED_MESSAGE })
  })

  it('returns null for an unknown failure code', () => {
    expect(readOAuthResult('?auth=google-evil')).toBeNull()
    expect(readOAuthResult(`?auth=${encodeURIComponent('<script>alert(1)</script>')}`)).toBeNull()
  })

  it('returns null when the link flag is not exactly 1', () => {
    expect(readOAuthResult('?linked=0')).toBeNull()
    expect(readOAuthResult(`?linked=${encodeURIComponent('<img>')}`)).toBeNull()
  })

  it('returns null for an empty query string', () => {
    expect(readOAuthResult('')).toBeNull()
    expect(readOAuthResult('?')).toBeNull()
  })

  it('prefers a known failure code over other parameters', () => {
    expect(readOAuthResult('?linked=1&auth=google-cancelled')).toEqual({
      kind: 'error',
      message: 'Google sign-in was cancelled.',
    })
  })
})
