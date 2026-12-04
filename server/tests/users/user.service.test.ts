import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { z } from 'zod'
import {
  clearCollection,
  connectTestDatabase,
  disconnectTestDatabase,
} from '../helpers/test-db.js'
import { User } from '../../src/modules/users/user.model.js'
import {
  createUser,
  DuplicateEmailError,
  findUserByEmail,
  isDuplicateEmailError,
  verifyUserPassword,
} from '../../src/modules/users/user.service.js'

const validInput = {
  displayName: 'Ada Lovelace',
  email: 'ada@example.com',
  password: 'correct horse battery staple',
}

beforeAll(async () => {
  await connectTestDatabase()
  await clearCollection('users')
  await User.init()
})

afterAll(async () => {
  // Leave no test data behind after the file finishes.
  await clearCollection('users')
  await disconnectTestDatabase()
})

beforeEach(async () => {
  await clearCollection('users')
})

describe('createUser', () => {
  it('creates a local account and returns safe user data without the hash', async () => {
    const user = await createUser({
      displayName: '  Ada Lovelace  ',
      email: '  Ada@Example.COM  ',
      password: validInput.password,
    })

    expect(user.email).toBe('ada@example.com')
    expect(user.displayName).toBe('Ada Lovelace')
    expect(user.provider).toBe('local')
    expect(typeof user._id).toBe('string')
    expect(user.createdAt).toBeInstanceOf(Date)
    expect(user).not.toHaveProperty('passwordHash')
    expect(JSON.stringify(user)).not.toContain('$argon2id$')
  })

  it('stores an Argon2id hash, never the plaintext password', async () => {
    await createUser(validInput)

    const raw = await User.collection.findOne({ email: 'ada@example.com' })

    expect(raw?.passwordHash).toMatch(/^\$argon2id\$/)
    expect(raw?.passwordHash).not.toContain(validInput.password)
  })

  it('rejects an invalid email with a Zod validation error', async () => {
    await expect(
      createUser({ ...validInput, email: 'not-an-email' }),
    ).rejects.toThrow(z.ZodError)
  })

  it('rejects a too-short password', async () => {
    await expect(createUser({ ...validInput, password: 'short' })).rejects.toThrow(z.ZodError)
  })

  it('rejects malformed input (non-object)', async () => {
    await expect(createUser('not an object')).rejects.toThrow(z.ZodError)
  })

  it('rejects a duplicate email with DuplicateEmailError', async () => {
    await createUser(validInput)

    await expect(createUser(validInput)).rejects.toThrow(DuplicateEmailError)
  })

  it('rejects a duplicate email even when the case differs', async () => {
    await createUser(validInput)

    await expect(createUser({ ...validInput, email: 'ADA@EXAMPLE.COM' })).rejects.toThrow(
      DuplicateEmailError,
    )
  })
})

describe('findUserByEmail', () => {
  it('finds a user by mixed-case email (normalizes before querying)', async () => {
    await createUser(validInput)

    const found = await findUserByEmail('  ADA@Example.COM  ')

    expect(found?.email).toBe('ada@example.com')
    // The hash is available for login verification...
    expect(found?.passwordHash).toMatch(/^\$argon2id\$/)
    // ...but never reaches an API response (verified by the model's toJSON test).
  })

  it('returns null for an unknown email', async () => {
    expect(await findUserByEmail('nobody@example.com')).toBeNull()
  })
})

describe('verifyUserPassword', () => {
  it('returns true for the correct password', async () => {
    await createUser(validInput)

    const user = await findUserByEmail(validInput.email)
    if (user === null) {
      throw new Error('expected the created user to be found')
    }

    expect(await verifyUserPassword(user, 'correct horse battery staple')).toBe(true)
  })

  it('returns false for an incorrect password', async () => {
    await createUser(validInput)

    const user = await findUserByEmail(validInput.email)
    if (user === null) {
      throw new Error('expected the created user to be found')
    }

    expect(await verifyUserPassword(user, 'wrong password')).toBe(false)
  })

  it('returns false for an account without a password (Google account)', async () => {
    const googleUser = await User.create({
      displayName: 'Grace Hopper',
      email: 'grace@example.com',
      provider: 'google',
      googleId: 'google-oauth2|55555',
    })

    expect(await verifyUserPassword(googleUser, 'anything')).toBe(false)
  })
})

describe('isDuplicateEmailError', () => {
  const localAccount = {
    displayName: 'Ada Lovelace',
    email: 'ada@example.com',
    passwordHash: 'placeholder-hash-not-verified',
    provider: 'local' as const,
  }

  it('recognizes a real duplicate-key error on the email index', async () => {
    await User.create(localAccount)

    const error = await User.create(localAccount).then(
      () => {
        throw new Error('expected the duplicate create to reject')
      },
      (reason: unknown) => reason,
    )

    expect(isDuplicateEmailError(error)).toBe(true)
  })

  it('does not treat a real duplicate-key error on googleId as a duplicate email', async () => {
    const googleAccount = {
      displayName: 'Grace Hopper',
      email: 'grace@example.com',
      provider: 'google' as const,
      googleId: 'google-oauth2|101010101',
    }
    await User.create(googleAccount)

    // Same googleId, different email: only the googleId index can conflict.
    const error = await User.create({ ...googleAccount, email: 'grace.hopper@example.com' }).then(
      () => {
        throw new Error('expected the duplicate create to reject')
      },
      (reason: unknown) => reason,
    )

    expect(isDuplicateEmailError(error)).toBe(false)
  })

  it('rejects a duplicate-key error whose key pattern is not the email index', () => {
    const error = Object.assign(new Error('E11000 duplicate key'), {
      code: 11000,
      keyPattern: { googleId: 1 },
    })

    expect(isDuplicateEmailError(error)).toBe(false)
  })

  it('rejects a duplicate-key error that carries no key pattern', () => {
    const error = Object.assign(new Error('E11000 duplicate key'), { code: 11000 })

    expect(isDuplicateEmailError(error)).toBe(false)
  })

  it('rejects errors that are not duplicate-key failures', () => {
    expect(isDuplicateEmailError(new Error('connection lost'))).toBe(false)
    expect(isDuplicateEmailError(null)).toBe(false)
    expect(isDuplicateEmailError({ code: 11001 })).toBe(false)
  })
})
