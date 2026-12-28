/**
 * OAuth landing-parameter reader (Milestone 4.4).
 *
 * The backend lands every OAuth outcome on the fixed frontend root:
 * `/?auth=<code>` for the five failure codes (M4.2) and `/?linked=1`
 * after a successful account link (M4.3). These pure functions turn a
 * query string into what a page should show — unknown or absent
 * parameters produce nothing, so a crafted link can never surface
 * arbitrary text. The pages consume the result once and then clean the
 * URL (a refresh must not replay a message).
 */

/** The five fixed failure codes the backend can send (no others exist). */
export type OAuthFailureCode =
  | 'google-invalid'
  | 'google-cancelled'
  | 'google-failed'
  | 'google-conflict'
  | 'google-unverified'

/** What a page should render for the landing parameters, if anything. */
export type OAuthResult =
  | { kind: 'error'; message: string }
  | { kind: 'linked'; message: string }
  | null

/** Shown after a successful link (`?linked=1`). */
export const LINKED_MESSAGE =
  'Your Google account has been linked. You can now sign in with Google.'

/** One fixed, provider-agnostic user-facing message per failure code. */
const FAILURE_MESSAGES: Record<OAuthFailureCode, string> = {
  'google-invalid': "Google sign-in couldn't be completed. Please try again.",
  'google-cancelled': 'Google sign-in was cancelled.',
  'google-failed': 'Something went wrong while signing in with Google. Please try again.',
  'google-conflict': 'This Google account is already associated with a different TaskFlow account.',
  'google-unverified': "Google couldn't verify this account's email address.",
}

function isOAuthFailureCode(value: string): value is OAuthFailureCode {
  return value in FAILURE_MESSAGES
}

/** Reads `?auth=` / `?linked=` from a query string; null when absent or unknown. */
export function readOAuthResult(search: string): OAuthResult {
  const params = new URLSearchParams(search)
  const code = params.get('auth')
  if (code !== null && isOAuthFailureCode(code)) {
    return { kind: 'error', message: FAILURE_MESSAGES[code] }
  }
  if (params.get('linked') === '1') {
    return { kind: 'linked', message: LINKED_MESSAGE }
  }
  return null
}
