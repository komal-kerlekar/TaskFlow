import { timingSafeEqual } from 'node:crypto'
import {
  calculatePKCECodeChallenge,
  randomNonce,
  randomPKCECodeVerifier,
  randomState,
} from 'openid-client'

/**
 * The pending Google OAuth transaction stored in the session by the start
 * route and consumed exactly once by the callback (Milestone 4.2).
 *
 * All four secrets are generated server-side and never leave the server:
 * `state` and `nonce` travel to Google inside the authorization URL (public
 * by design), while `codeVerifier` and `createdAt` stay in the session only.
 *
 * Milestone 4.3 adds `purpose` and `userId`: a transaction now says WHAT it
 * authorizes (a sign-in or an account link) and, for a link, WHICH
 * authenticated user it is bound to. The callback reads both strictly
 * (`resolveTransactionPurpose`) so a sign-in transaction can never complete
 * a link and vice versa. M4.2 transactions stored without a purpose remain
 * valid sign-in transactions.
 */
export interface OAuthTransaction {
  /** Random value binding the callback to the session that started the flow. */
  state: string
  /** Random value echoed in the ID token so we can detect token substitution. */
  nonce: string
  /** PKCE code verifier, exchanged for the code_challenge sent to Google. */
  codeVerifier: string
  /** S256 challenge derived from `codeVerifier`, sent to Google. */
  codeChallenge: string
  /** Epoch milliseconds when the transaction was created (expiry anchor). */
  createdAt: number
  /** What this transaction authorizes; absent means sign-in (M4.2 legacy). */
  purpose?: TransactionPurpose
  /** For `purpose: 'link'`: the authenticated user the link binds to. */
  userId?: string
}

/** The two things a Google OAuth transaction can authorize. */
export type TransactionPurpose = 'sign-in' | 'link'

/**
 * How long a started transaction stays valid: 10 minutes (approved M4.2
 * scope). A transaction older than this is discarded when the callback
 * arrives, even if state and nonce would otherwise match.
 */
export const OAUTH_TRANSACTION_TTL_MS = 10 * 60 * 1000

/** The session shape this module reads from and clears. */
export interface OAuthTransactionStore {
  oauth?: OAuthTransaction
}

/**
 * Generate a fresh transaction. `now` is the single clock reading the caller
 * uses for the whole callback (Milestone 4.2: one consistent timestamp for
 * expiry and issued-at checks, which also keeps tests deterministic).
 *
 * `purpose` defaults to `'sign-in'` so every M4.2 call site keeps working
 * unchanged; `userId` is stored only when provided (link transactions).
 */
export async function createOAuthTransaction(
  now: number = Date.now(),
  purpose: TransactionPurpose = 'sign-in',
  userId?: string,
): Promise<OAuthTransaction> {
  const codeVerifier = randomPKCECodeVerifier()
  const codeChallenge = await calculatePKCECodeChallenge(codeVerifier)
  const transaction: OAuthTransaction = {
    state: randomState(),
    nonce: randomNonce(),
    codeVerifier,
    codeChallenge,
    createdAt: now,
    purpose,
  }
  if (userId !== undefined) {
    transaction.userId = userId
  }
  return transaction
}

/**
 * Strictly resolve what a consumed transaction authorizes (Milestone 4.3):
 *
 * - No `purpose` at all → `'sign-in'`: M4.2 transactions predate the field
 *   and must keep working (backward compatibility, approved decision).
 * - `'sign-in'` / `'link'` → returned verbatim.
 * - Anything else — `''`, `'LINK'`, numbers, `null`, objects — is unknown
 *   or malformed session data and resolves to `null`, which the callback
 *   rejects as google-invalid. Session data is server-side JSON, so the
 *   runtime check matters regardless of the static type.
 *
 * The `userId` binding is deliberately NOT checked here: it needs the
 * current session's user and belongs to the callback's purpose gate.
 */
export function resolveTransactionPurpose(transaction: {
  purpose?: unknown
}): TransactionPurpose | null {
  const purpose = transaction.purpose
  if (purpose === undefined) {
    return 'sign-in'
  }
  if (purpose === 'sign-in' || purpose === 'link') {
    return purpose
  }
  return null
}

/** True when the transaction is older than {@link OAUTH_TRANSACTION_TTL_MS}. */
export function isTransactionExpired(transaction: OAuthTransaction, now: number): boolean {
  return now - transaction.createdAt > OAUTH_TRANSACTION_TTL_MS
}

/**
 * Consume the session's pending transaction for an incoming callback — the
 * one-time gate every callback outcome passes through:
 *
 * - No transaction, an expired one, or a state mismatch → `null`. An expired
 *   transaction is cleared; a state mismatch KEEPS the transaction so a
 *   legitimate callback that arrives later (correct state, within the TTL)
 *   can still succeed — mismatches must not burn the real attempt.
 * - Matching state → the transaction is deleted from the session BEFORE the
 *   caller processes any outcome, so cancellation, token-exchange failure,
 *   account conflict and success all consume it exactly once. Replay of the
 *   same callback then finds nothing and is rejected.
 *
 * `now` is the caller's single clock reading for this callback. The state
 * comparison is length-guarded and constant-time (the project's pattern for
 * comparing secrets, cf. `timingSafeStringEqual` in csrf.ts — that helper is
 * restricted to 64-hex CSRF tokens, so OAuth state gets its own equivalent).
 */
export function consumeOAuthTransaction(
  store: OAuthTransactionStore,
  state: string | undefined,
  now: number,
): OAuthTransaction | null {
  const transaction = store.oauth
  if (transaction === undefined) {
    return null
  }
  if (isTransactionExpired(transaction, now)) {
    store.oauth = undefined
    return null
  }
  if (state === undefined || !statesMatch(state, transaction.state)) {
    return null
  }
  store.oauth = undefined
  return transaction
}

/** Constant-time comparison of the callback state against the stored one. */
function statesMatch(a: string, b: string): boolean {
  const bufferA = Buffer.from(a, 'utf8')
  const bufferB = Buffer.from(b, 'utf8')
  if (bufferA.length !== bufferB.length) {
    return false
  }
  return timingSafeEqual(bufferA, bufferB)
}
