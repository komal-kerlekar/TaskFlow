import { verifyPassword } from '../users/password.js'
import { findUserById, findUserCredentialsByEmail, type SafeUser } from '../users/user.service.js'

/**
 * Precomputed dummy Argon2id hash, generated ONCE with the same approved
 * parameters as every real password hash (see password.ts) over a random
 * 32-byte value. It is checked when no stored hash exists, so an unknown
 * email costs about the same CPU work as a real password check.
 *
 * Purpose: reduce the account-enumeration signal — the response for an
 * unknown email does the same hash computation as the response for a known
 * one, and the caller sees the same generic failure.
 *
 * Limitations (documented deliberately — no timing claim is made or tested):
 * - The database lookup still differs (a row is returned or not), so a
 *   small residual timing difference remains; this is not perfect timing
 *   equalization.
 * - It only blunts coarse, automated enumeration; a determined attacker
 *   with many samples may still distinguish the paths.
 * - The hash is public (it lives in source). That is harmless: it hashes
 *   a random value nobody knows, so no user's password can match it.
 * - Tests assert that the dummy verification RUNS, not that timings match.
 */
const DUMMY_PASSWORD_HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$X0kCW7A3eESNOu3/ZOlpkA$j8vfVtpdO8RS35OzGYiNfbce5ve9ZGO8iVH2ZtZlo2E'

/**
 * Run one password verification and convert ANY verification failure into
 * `false` — including a stored hash that parses but is corrupt, which makes
 * argon2's native layer throw a plain Error that password verification
 * rethrows. Authentication fails closed (invalid credentials) instead of
 * crashing the request or exposing internal details.
 *
 * Only the hash check itself is wrapped: database errors are never
 * swallowed here, so an outage still surfaces as a server error rather
 * than being reported as a wrong password.
 */
async function verificationFailsClosed(plain: string, hash: string): Promise<boolean> {
  try {
    return await verifyPassword(plain, hash)
  } catch {
    return false
  }
}

/**
 * Verify an email/password pair — the single entry point for password
 * authentication (called by the login endpoint in auth.routes.ts).
 *
 * - Unknown email or passwordless account (future Google account): one
 *   dummy verification runs, then `null` — both cases look identical from
 *   the outside.
 * - Known email, wrong password or unusable stored hash: `null`.
 * - Success: the account reloaded as `SafeUser` via `findUserById`.
 *
 * The returned object is built from a hash-free query; the credentials
 * (including the hash) never leave this module. Passwords and hashes are
 * never logged.
 */
export async function authenticate(
  email: string,
  plainPassword: string,
): Promise<SafeUser | null> {
  const credentials = await findUserCredentialsByEmail(email)

  if (credentials === null) {
    await verificationFailsClosed(plainPassword, DUMMY_PASSWORD_HASH)
    return null
  }

  const passwordMatches = await verificationFailsClosed(plainPassword, credentials.passwordHash)
  if (!passwordMatches) {
    return null
  }

  return findUserById(credentials.id)
}
