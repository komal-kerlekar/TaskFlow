import argon2 from 'argon2'

/**
 * Approved Argon2id parameters (OWASP password-storage baseline):
 * 19 MiB memory, 2 iterations, 1 degree of parallelism, 32-byte hash.
 * Stated explicitly so the hashing cost is visible and cannot silently change.
 */
const ARGON2ID_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
  hashLength: 32,
} as const

/**
 * Hash a plaintext password with Argon2id.
 * Argon2 generates a fresh random salt for every call, so the same password
 * never produces the same hash. The plaintext is used only for hashing and
 * is never stored or logged.
 */
export async function hashPassword(plain: string): Promise<string> {
  return argon2.hash(plain, ARGON2ID_OPTIONS)
}

/**
 * Verify a plaintext password against a stored hash.
 *
 * The stored hash embeds its algorithm, parameters, and salt, so verification
 * re-runs the hash function with those same inputs and compares the results —
 * the original password is never "decrypted".
 *
 * Argon2's hash-string parser rejects malformed or unsupported hashes with a
 * TypeError; that means "this stored value cannot be verified" and returns
 * false, so a damaged stored value can never crash an authentication attempt.
 * Any other error is operational rather than a password mismatch and is
 * rethrown, so a server fault is never reported as an incorrect password.
 */
export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  if (hash.length === 0) {
    return false
  }
  try {
    return await argon2.verify(hash, plain)
  } catch (error) {
    if (error instanceof TypeError) {
      return false
    }
    throw error
  }
}
