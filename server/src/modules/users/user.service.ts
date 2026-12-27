import { isValidObjectId } from 'mongoose'
import { hashPassword } from './password.js'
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

/**
 * The only shape that legitimately carries a password hash: three scalar
 * fields, produced by exactly one function (`findUserCredentialsByEmail`),
 * consumed only by the authentication service.
 */
export interface UserCredentials {
  id: string
  email: string
  passwordHash: string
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

/**
 * Project a document down to the safe shape — no hash, no internal fields.
 * Exported in Milestone 4.2 so the Google callback returns the exact same
 * `{ user }` envelope as password login from this one mapping.
 */
export function toSafeUser(user: UserDocument): SafeUser {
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
 * Find a user by id for ordinary application use. The query does NOT select
 * the password hash (the schema excludes it by default), so the hash is
 * physically absent from the loaded document — serialization tricks such as
 * `toObject()` or `.lean()` cannot expose what was never fetched. Returns
 * plain safe data, never a Mongoose document.
 */
export async function findUserById(id: string): Promise<SafeUser | null> {
  if (!isValidObjectId(id)) {
    // A malformed id would make Mongoose throw a CastError; it simply means
    // "no such user".
    return null
  }
  const user = await User.findById(id)
  return user === null ? null : toSafeUser(user)
}

/**
 * Credentials for password verification ONLY. This is the single function
 * in the codebase whose return type contains a password hash: a minimal
 * plain object with exactly `id`, `email`, and `passwordHash` — never a
 * Mongoose document, never safe-to-serialize user data. It exists for the
 * authentication service and must not be used by controllers or other
 * application-facing code.
 *
 * Returns `null` both for an unknown email and for an account without a
 * password (a future Google account), so callers cannot tell the two apart.
 */
export async function findUserCredentialsByEmail(email: string): Promise<UserCredentials | null> {
  const user = await User.findOne({ email: normalizeEmail(email) }).select('+passwordHash')
  if (user === null || !user.passwordHash) {
    return null
  }
  return {
    id: user._id.toString(),
    email: user.email,
    passwordHash: user.passwordHash,
  }
}

/**
 * Validate, normalize, hash, and store a new password-based ("local") account.
 *
 * - Invalid input surfaces as ZodError (the registration endpoint maps it
 *   to HTTP 400 with field-level details).
 * - A duplicate email surfaces as DuplicateEmailError (mapped to HTTP 409).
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
