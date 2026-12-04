import { describe, expect, it } from 'vitest'
import {
  createUserSchema,
  emailSchema,
  normalizeEmail,
} from '../../src/modules/users/user.validation.js'

describe('normalizeEmail', () => {
  it('trims surrounding whitespace and lowercases the address', () => {
    expect(normalizeEmail('  Ada@Example.COM  ')).toBe('ada@example.com')
  })
})

describe('emailSchema', () => {
  it('normalizes the address as part of parsing', () => {
    expect(emailSchema.parse('  USER@Example.com ')).toBe('user@example.com')
  })

  it('rejects a malformed address', () => {
    expect(emailSchema.safeParse('not-an-email').success).toBe(false)
  })

  it('rejects an address longer than 254 characters', () => {
    const longEmail = `${'a'.repeat(249)}@example.com`
    expect(emailSchema.safeParse(longEmail).success).toBe(false)
  })
})

describe('createUserSchema', () => {
  const validInput = {
    displayName: '  Ada Lovelace  ',
    email: '  Ada@Example.COM  ',
    password: 'correct horse battery staple',
  }

  it('accepts valid input and returns normalized values', () => {
    expect(createUserSchema.parse(validInput)).toEqual({
      displayName: 'Ada Lovelace',
      email: 'ada@example.com',
      password: 'correct horse battery staple',
    })
  })

  it('rejects a missing email', () => {
    const result = createUserSchema.safeParse({
      displayName: 'Ada Lovelace',
      password: 'correct horse battery staple',
    })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues[0]?.path).toEqual(['email'])
    }
  })

  it('rejects a non-string email (malformed input)', () => {
    const result = createUserSchema.safeParse({
      displayName: 'Ada Lovelace',
      email: 12345,
      password: 'correct horse battery staple',
    })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues[0]?.path).toEqual(['email'])
    }
  })

  it('rejects a password shorter than 8 characters', () => {
    const result = createUserSchema.safeParse({
      displayName: 'Ada Lovelace',
      email: 'ada@example.com',
      password: 'short',
    })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues[0]?.path).toEqual(['password'])
    }
  })

  it('rejects a password longer than 128 characters', () => {
    const result = createUserSchema.safeParse({
      displayName: 'Ada Lovelace',
      email: 'ada@example.com',
      password: 'a'.repeat(129),
    })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues[0]?.path).toEqual(['password'])
    }
  })

  it('accepts boundary passwords of exactly 8 and 128 characters', () => {
    expect(
      createUserSchema.safeParse({
        displayName: 'Ada Lovelace',
        email: 'ada@example.com',
        password: '12345678',
      }).success,
    ).toBe(true)
    expect(
      createUserSchema.safeParse({
        displayName: 'Ada Lovelace',
        email: 'ada@example.com',
        password: 'a'.repeat(128),
      }).success,
    ).toBe(true)
  })

  it('does not trim the password (spaces may be intentional)', () => {
    const result = createUserSchema.parse({
      displayName: 'Ada Lovelace',
      email: 'ada@example.com',
      password: '  keep spaces  ',
    })
    expect(result.password).toBe('  keep spaces  ')
  })

  it('rejects a display name shorter than 2 characters after trimming', () => {
    const result = createUserSchema.safeParse({
      displayName: ' A ',
      email: 'ada@example.com',
      password: 'correct horse battery staple',
    })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues[0]?.path).toEqual(['displayName'])
    }
  })

  it('rejects a display name longer than 64 characters', () => {
    const result = createUserSchema.safeParse({
      displayName: 'a'.repeat(65),
      email: 'ada@example.com',
      password: 'correct horse battery staple',
    })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues[0]?.path).toEqual(['displayName'])
    }
  })

  it('rejects a display name containing a newline', () => {
    const result = createUserSchema.safeParse({
      displayName: 'Ada\nLovelace',
      email: 'ada@example.com',
      password: 'correct horse battery staple',
    })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues[0]?.path).toEqual(['displayName'])
      expect(result.error.issues[0]?.message).toMatch(/control character/)
    }
  })

  it('rejects a display name containing a tab or a null byte', () => {
    for (const displayName of ['Ada\tLovelace', 'Ada\u0000Lovelace']) {
      const result = createUserSchema.safeParse({
        displayName,
        email: 'ada@example.com',
        password: 'correct horse battery staple',
      })
      expect(result.success).toBe(false)
    }
  })

  it('accepts a display name with ordinary internal spaces', () => {
    // Trim only removes the ends — internal spacing is legitimate and kept.
    const result = createUserSchema.parse({
      displayName: 'Ada  Lovelace',
      email: 'ada@example.com',
      password: 'correct horse battery staple',
    })
    expect(result.displayName).toBe('Ada  Lovelace')
  })

  it('strips unknown fields instead of failing on them', () => {
    const result = createUserSchema.parse({
      ...validInput,
      isAdmin: true,
    })
    expect(result).not.toHaveProperty('isAdmin')
  })
})
