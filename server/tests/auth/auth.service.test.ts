import argon2 from 'argon2'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearCollection,
  connectTestDatabase,
  disconnectTestDatabase,
} from '../helpers/test-db.js'
import { User } from '../../src/modules/users/user.model.js'
import { createUser } from '../../src/modules/users/user.service.js'
import { authenticate } from '../../src/modules/auth/auth.service.js'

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
  await clearCollection('users')
  await disconnectTestDatabase()
})

beforeEach(async () => {
  await clearCollection('users')
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('authenticate', () => {
  it('returns a SafeUser for the correct password', async () => {
    const created = await createUser(validInput)

    const user = await authenticate(validInput.email, validInput.password)

    expect(user?._id).toBe(created._id)
    expect(user?.email).toBe('ada@example.com')
    expect(user?.provider).toBe('local')
    expect(user).not.toHaveProperty('passwordHash')
    expect(JSON.stringify(user)).not.toContain('$argon2id$')
  })

  it('returns null for an incorrect password', async () => {
    await createUser(validInput)

    expect(await authenticate(validInput.email, 'wrong password')).toBeNull()
  })

  it('returns null for an unknown email and verifies against a dummy hash', async () => {
    const verifySpy = vi.spyOn(argon2, 'verify')

    const result = await authenticate('nobody@example.com', 'any password attempt')

    expect(result).toBeNull()
    // Exactly one verification ran, and it used a real Argon2id hash — the
    // precomputed dummy — even though no account exists.
    expect(verifySpy).toHaveBeenCalledTimes(1)
    const [hashUsed] = verifySpy.mock.calls[0]
    expect(hashUsed).toMatch(/^\$argon2id\$/)
  })

  it('treats a passwordless Google account exactly like an unknown email', async () => {
    await User.create({
      displayName: 'Grace Hopper',
      email: 'grace@example.com',
      provider: 'google',
      googleId: 'google-oauth2|55555',
    })
    const verifySpy = vi.spyOn(argon2, 'verify')

    const result = await authenticate('grace@example.com', 'any password attempt')

    expect(result).toBeNull()
    // Same observable behavior as an unknown email: one dummy verification,
    // so the two cases cannot be told apart from the outside.
    expect(verifySpy).toHaveBeenCalledTimes(1)
    const [hashUsed] = verifySpy.mock.calls[0]
    expect(hashUsed).toMatch(/^\$argon2id\$/)
  })

  it('fails safely when the stored hash is malformed', async () => {
    await createUser(validInput)
    await User.collection.updateOne(
      { email: 'ada@example.com' },
      { $set: { passwordHash: 'not-a-valid-hash' } },
    )

    // Argon2's parser rejects this with a TypeError; verification reports
    // "does not match" instead of crashing.
    expect(await authenticate(validInput.email, 'correct horse battery staple')).toBeNull()
  })

  it('fails closed when the stored hash parses but its digest is corrupt', async () => {
    await createUser(validInput)
    // Valid Argon2id structure, but the digest is far too short for the
    // declared parameters: argon2's native layer throws a plain Error that
    // password verification rethrows — authenticate must catch it and fail
    // closed rather than crash the request.
    await User.collection.updateOne(
      { email: 'ada@example.com' },
      { $set: { passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$AAAA$BBBB' } },
    )

    expect(await authenticate(validInput.email, 'correct horse battery staple')).toBeNull()
  })
})
