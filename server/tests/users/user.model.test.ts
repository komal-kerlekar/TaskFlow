import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import {
  clearCollection,
  connectTestDatabase,
  disconnectTestDatabase,
} from '../helpers/test-db.js'
import { User } from '../../src/modules/users/user.model.js'

const localUser = {
  displayName: 'Ada Lovelace',
  email: 'ada@example.com',
  passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHQ$YWJjZGVmZ2hpamtsbW5vcA',
  provider: 'local' as const,
}

beforeAll(async () => {
  await connectTestDatabase()
  // Start clean — also removes leftovers from an interrupted earlier run.
  await clearCollection('users')
  // Wait for the unique email index to exist before testing uniqueness.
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

describe('User model', () => {
  it('saves a valid local user with timestamps', async () => {
    const user = await User.create(localUser)

    expect(user.email).toBe('ada@example.com')
    expect(user.provider).toBe('local')
    expect(user.createdAt).toBeInstanceOf(Date)
    expect(user.updatedAt).toBeInstanceOf(Date)
  })

  it('normalizes email case and whitespace on save (storage backstop)', async () => {
    const user = await User.create({ ...localUser, email: '  MIXED@Case.COM  ' })

    expect(user.email).toBe('mixed@case.com')

    const found = await User.findById(user._id)
    expect(found?.email).toBe('mixed@case.com')
  })

  it('rejects a duplicate email at the database level (unique index)', async () => {
    await User.create(localUser)

    await expect(User.create(localUser)).rejects.toMatchObject({ code: 11000 })
  })

  it('rejects a duplicate email regardless of case', async () => {
    await User.create(localUser)

    await expect(User.create({ ...localUser, email: 'ADA@EXAMPLE.COM' })).rejects.toMatchObject(
      { code: 11000 },
    )
  })

  it('requires a password hash for local accounts', async () => {
    const user = new User({
      displayName: 'Ada Lovelace',
      email: 'ada@example.com',
      provider: 'local',
    })

    await expect(user.validate()).rejects.toThrow(/passwordHash/)
  })

  it('allows a Google account without a password hash (future Milestone 4)', async () => {
    const user = await User.create({
      displayName: 'Grace Hopper',
      email: 'grace@example.com',
      provider: 'google',
      googleId: 'google-oauth2|101010101',
    })

    expect(user.provider).toBe('google')
    expect(user.passwordHash).toBeUndefined()
  })

  it('rejects the same Google identity twice (unique sparse googleId)', async () => {
    const googleAccount = {
      displayName: 'Grace Hopper',
      email: 'grace@example.com',
      provider: 'google' as const,
      googleId: 'google-oauth2|101010101',
    }
    await User.create(googleAccount)

    await expect(
      User.create({ ...googleAccount, email: 'grace.hopper@example.com' }),
    ).rejects.toMatchObject({ code: 11000 })
  })

  it('rejects an unknown authentication provider', async () => {
    const user = new User({ ...localUser, provider: 'github' })

    await expect(user.validate()).rejects.toThrow(/provider/)
  })

  it('rejects an email longer than 254 characters (schema backstop)', async () => {
    // Bypasses the service/Zod layer on purpose: the schema must hold the
    // limit even for direct model operations.
    const user = new User({ ...localUser, email: `${'a'.repeat(250)}@example.com` })

    await expect(user.validate()).rejects.toThrow(/maximum allowed length/)
  })

  it('accepts an email of exactly 254 characters at the schema level', async () => {
    const user = new User({ ...localUser, email: `${'a'.repeat(242)}@example.com` })

    // 242 local-part characters + '@example.com' (12) = 254: the boundary
    // must stay valid so Zod and Mongoose enforce the same limit.
    await user.validate()
  })

  it('hides the password hash from normal queries (select: false)', async () => {
    await User.create(localUser)

    const found = await User.findOne({ email: 'ada@example.com' })

    expect(found?.passwordHash).toBeUndefined()
  })

  it('allows explicitly selecting the hash for login verification', async () => {
    await User.create(localUser)

    const found = await User.findOne({ email: 'ada@example.com' }).select('+passwordHash')

    expect(found?.passwordHash).toBe(localUser.passwordHash)
  })

  it('never serializes the password hash to JSON, even when selected', async () => {
    await User.create(localUser)

    const found = await User.findOne({ email: 'ada@example.com' }).select('+passwordHash')
    const json = JSON.stringify(found)

    expect(json).not.toContain('passwordHash')
    expect(json).not.toContain('$argon2id$')
  })

  it('supports sparse-unique googleId: many local accounts without one', async () => {
    await User.create(localUser)
    await User.create({
      ...localUser,
      email: 'second@example.com',
      displayName: 'Second User',
    })

    const count = await User.countDocuments()
    expect(count).toBe(2)
  })
})
