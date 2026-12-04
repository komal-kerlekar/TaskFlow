import { hashPassword, verifyPassword } from './password.js'
import { User, type AuthProvider, type UserDocument } from './user.model.js'
import { createUserSchema, normalizeEmail } from './user.validation.js'

/**
 * User data that is safe to return from the service or serialize into an
 * API response. It is a plain object that structurally cannot contain the
 * password hash — there is no field to leak.
 */
export interface SafeUser {
  _id: string
  displayName: string
  email: string
  provider: AuthProvider
  googleId?: string
  createdAt: Date
  updatedAt: Date
}

/** An account with this email already exists. Milestone 2 maps it to HTTP 409. */
export class DuplicateEmailError extends Error {
  constructor() {
    super('An account with this email already exists')
    this.name = 'DuplicateEmailError'
  }
}

/**
 * MongoDB reports unique-index violations as error code 11000 (E11000).
 * We rely on the database index instead of a "check, then insert" pre-query:
 * a pre-query would still allow two simultaneous registrations to both pass
 * the check before either one inserts.
 *
 * Only the email index counts: a future unique field (for example googleId)
 * must never be reported as a duplicate-email conflict. The conflict is
 * identified from the error's `keyPattern`, which names the index that
 * violated; an error without a key pattern cannot be attributed and is
 * therefore not treated as a duplicate email.
 */
export function isDuplicateEmailError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false
  }
  if (!('code' in error) || error.code !== 11000) {
    return false
  }
  const keyPattern = 'keyPattern' in error ? error.keyPattern : undefined
  return typeof keyPattern === 'object' && keyPattern !== null && 'email' in keyPattern
}

/** Project a document down to the safe shape — no hash, no internal fields. */
function toSafeUser(user: UserDocument): SafeUser {
  return {
    _id: user._id.toString(),
    displayName: user.displayName,
    email: user.email,
    provider: user.provider,
    googleId: user.googleId,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  }
}

/**
 * Validate, normalize, hash, and store a new password-based ("local") account.
 *
 * - Invalid input surfaces as ZodError (Milestone 2 maps it to HTTP 400).
 * - A duplicate email surfaces as DuplicateEmailError (HTTP 409 later).
 * - The returned object has no passwordHash field at all.
 */
export async function createUser(input: unknown): Promise<SafeUser> {
  const data = createUserSchema.parse(input)

  const passwordHash = await hashPassword(data.password)

  try {
    const user = await User.create({
      displayName: data.displayName,
      email: data.email,
      passwordHash,
      provider: 'local',
    })
    return toSafeUser(user)
  } catch (error) {
    if (isDuplicateEmailError(error)) {
      throw new DuplicateEmailError()
    }
    throw error
  }
}

/**
 * Find a user by email. The address is normalized first, so any casing or
 * surrounding whitespace still matches. The password hash is selected
 * because this lookup exists for login verification; API responses are
 * protected separately by the schema's toJSON transform.
 */
export async function findUserByEmail(email: string): Promise<UserDocument | null> {
  return User.findOne({ email: normalizeEmail(email) }).select('+passwordHash')
}

/**
 * Verify a plaintext password against the user's stored hash.
 * Accounts without a password (future Google accounts) always fail.
 */
export async function verifyUserPassword(user: UserDocument, plain: string): Promise<boolean> {
  if (!user.passwordHash) {
    return false
  }
  return verifyPassword(plain, user.passwordHash)
}
