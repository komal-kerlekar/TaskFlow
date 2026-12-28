import { describe, expect, it } from 'vitest'
import {
  describeAuthError,
  formatRetryAfter,
  validateLoginForm,
  validatePasswordField,
  validateRegisterForm,
} from './authForm.ts'

describe('validateLoginForm', () => {
  it('requires both fields', () => {
    expect(validateLoginForm({ email: '', password: '' })).toEqual({
      email: 'Enter your email address.',
      password: 'Enter your password.',
    })
  })

  it('rejects malformed emails', () => {
    expect(validateLoginForm({ email: 'not-an-email', password: 'long-enough' })).toEqual({
      email: 'Enter a valid email address.',
    })
  })

  it('accepts an address the way the server normalizes it (trim + lowercase)', () => {
    expect(validateLoginForm({ email: '  Ada@Example.COM  ', password: 'long-enough' })).toEqual({})
  })

  it('applies the server password bounds (8–128, untrimmed)', () => {
    expect(validateLoginForm({ email: 'ada@example.com', password: 'short' })).toEqual({
      password: 'Password must be at least 8 characters.',
    })
    expect(validateLoginForm({ email: 'ada@example.com', password: 'x'.repeat(129) })).toEqual({
      password: 'Password must be 128 characters or fewer.',
    })
    // Leading/trailing spaces are part of a password, not padding.
    expect(validateLoginForm({ email: 'ada@example.com', password: ' 12345678 ' })).toEqual({})
  })
})

describe('validateRegisterForm', () => {
  const valid = { displayName: 'Ada Lovelace', email: 'ada@example.com', password: 'long-enough' }

  it('returns no errors for input the server accepts', () => {
    expect(validateRegisterForm(valid)).toEqual({})
  })

  it('enforces the display-name rules (trim, 2–64, no control characters)', () => {
    expect(validateRegisterForm({ ...valid, displayName: 'A' })).toEqual({
      displayName: 'Display name must be at least 2 characters.',
    })
    expect(validateRegisterForm({ ...valid, displayName: 'Ada\nLovelace' })).toEqual({
      displayName: 'Display name must not contain control characters.',
    })
    expect(validateRegisterForm({ ...valid, displayName: `  ${'x'.repeat(65)}  ` })).toEqual({
      displayName: 'Display name must be 64 characters or fewer.',
    })
    expect(validateRegisterForm({ ...valid, displayName: '  Ada  ' })).toEqual({})
  })

  it('requires all three fields', () => {
    expect(validateRegisterForm({ displayName: '', email: '', password: '' })).toEqual({
      displayName: 'Enter your display name.',
      email: 'Enter your email address.',
      password: 'Enter your password.',
    })
  })
})

describe('formatRetryAfter', () => {
  const cases: Array<[number, string]> = [
    [1, '1 second'],
    [45, '45 seconds'],
    [59, '59 seconds'],
    [60, '1 minute'],
    [90, '2 minutes'],
    [900, '15 minutes'],
  ]

  it.each(cases)('formats %i seconds as %s', (seconds, expected) => {
    expect(formatRetryAfter(seconds)).toBe(expected)
  })
})

describe('describeAuthError', () => {
  it('shows the server message for invalid credentials (401)', () => {
    expect(describeAuthError({ status: 401, message: 'Invalid email or password' })).toEqual({
      fieldErrors: {},
      formError: 'Invalid email or password',
    })
  })

  it('shows the server message for a duplicate email (409)', () => {
    expect(
      describeAuthError({ status: 409, message: 'An account with this email already exists' }),
    ).toEqual({
      fieldErrors: {},
      formError: 'An account with this email already exists',
    })
  })

  it('maps 400 details onto fields and ignores unknown paths', () => {
    expect(
      describeAuthError({
        status: 400,
        message: 'Invalid request',
        details: [
          { path: 'password', message: 'Too short' },
          { path: 'body.email', message: 'not a top-level field' },
        ],
      }),
    ).toEqual({ fieldErrors: { password: 'Too short' }, formError: null })
  })

  it('falls back to the 400 message when no detail maps to a known field', () => {
    expect(
      describeAuthError({
        status: 400,
        message: 'Invalid request',
        details: [{ path: 'somethingElse', message: 'x' }],
      }),
    ).toEqual({ fieldErrors: {}, formError: 'Invalid request' })
  })

  it('appends the Retry-After wait to rate-limit feedback (429)', () => {
    const display = describeAuthError({
      status: 429,
      message: 'Too many requests. Please try again later.',
      retryAfter: 45,
    })

    expect(display.fieldErrors).toEqual({})
    expect(display.formError).toBe('Too many requests. Please try again later. Try again in 45 seconds.')
  })

  it('shows just the server message when a 429 has no Retry-After', () => {
    expect(
      describeAuthError({ status: 429, message: 'Too many requests. Please try again later.' }).formError,
    ).toBe('Too many requests. Please try again later.')
  })

  it('uses a generic connection message for network failures (no status)', () => {
    const display = describeAuthError({ message: 'Failed to fetch' })

    expect(display.fieldErrors).toEqual({})
    expect(display.formError).toContain('connection')
  })

  it('uses a generic message when the payload is missing entirely', () => {
    expect(describeAuthError(undefined).formError).toBe('Something went wrong. Please try again.')
  })
})

describe('validatePasswordField', () => {
  it('accepts a password within the server bounds', () => {
    expect(validatePasswordField('correct-horse-battery')).toBeUndefined()
  })

  it('requires a value', () => {
    expect(validatePasswordField('')).toBe('Enter your password.')
  })

  it('enforces the 8-character minimum', () => {
    expect(validatePasswordField('short')).toBe('Password must be at least 8 characters.')
  })

  it('enforces the 128-character maximum', () => {
    expect(validatePasswordField('x'.repeat(129))).toBe('Password must be 128 characters or fewer.')
  })
})
