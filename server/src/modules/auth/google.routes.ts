import { Router, type Request, type Response } from 'express'
import {
  AuthorizationResponseError,
  ClientError,
  authorizationCodeGrant,
  buildAuthorizationUrl,
  type Configuration,
  type CustomFetch,
  type IDToken,
} from 'openid-client'
import type { AppConfig } from '../../config.js'
import { createRateLimiter } from '../../middleware/rate-limit.js'
import {
  UNAUTHENTICATED_BODY,
  startAuthenticatedSession,
  validationErrorBody,
} from './auth.routes.js'
import { authenticate } from './auth.service.js'
import { linkStartSchema } from './auth.validation.js'
import {
  extractGoogleProfile,
  linkGoogleAccount,
  resolveGoogleAccount,
} from './google.service.js'
import {
  consumeOAuthTransaction,
  createOAuthTransaction,
  resolveTransactionPurpose,
  type TransactionPurpose,
} from './oauth.transaction.js'
import { discoverGoogleClient } from './oidc.js'
import { findUserById } from '../users/user.service.js'

/**
 * Google sign-in endpoints (Milestones 4.2/4.3): GET /api/v1/auth/google,
 * GET /api/v1/auth/google/callback, and POST /api/v1/auth/google/link
 * (link a Google identity to the already signed-in account). Mounted by
 * createApp after the password auth router, and only when Google
 * configuration exists.
 *
 * Flow invariants (approved M4.2 plan):
 * - Start: create a state/nonce/PKCE-S256 transaction, persist it in the
 *   session, redirect to Google using discovery metadata. The client
 *   secret never appears in the authorization URL or any response.
 * - Callback: ONE `Date.now()` at entry drives both transaction expiry
 *   and the ID token issued-at bounds, so the checks share a single
 *   consistent clock (deterministic tests, approved clarification).
 * - The matching transaction is consumed BEFORE any outcome is processed
 *   — cancellation, token-exchange failure, conflict and success all
 *   consume it exactly once; replay finds nothing. A state mismatch does
 *   NOT burn the transaction (a late legitimate callback can still win).
 * - The callback's derived URL must match the configured redirect URI's
 *   origin and pathname before any token exchange (review safeguard):
 *   crafted request targets or unexpected paths fail as google-invalid.
 * - Token exchange, ID token validation (signature, issuer, audience,
 *   expiry, issued-at, nonce, azp) and JWKS retrieval all run inside
 *   openid-client with signature checks enabled (see oidc.ts).
 * - Every handled failure answers with a fixed `?auth=<code>` redirect
 *   to the frontend — five codes only, no provider text, no query echo.
 *   Provider error descriptions, authorization codes, tokens, claims and
 *   callback parameters are NEVER logged or put into a Location header;
 *   logs carry only an error's name, code and message (all static strings
 *   in the library — verified against openid-client v6.9.1 /
 *   oauth4webapi v3.8.9 sources).
 * - Unattributable duplicate-key errors and unexpected non-OAuth errors
 *   propagate to the centralized handler as 500 — nothing authenticates.
 *
 * Linking invariants (approved M4.3 plan):
 * - POST /google/link accepts ONLY the current password; identity comes
 *   from the session (never the body), the account must not already have
 *   a googleId, and the 409 body is fixed and provider-agnostic.
 * - The link transaction carries `purpose: 'link'` and the session user's
 *   id; the callback resolves purpose STRICTLY (absent → sign-in for M4.2
 *   compatibility, unknown/malformed → google-invalid) and requires the
 *   binding to match the current session before any token exchange.
 * - Linking writes only `googleId`, via a conditional update that never
 *   overwrites an existing identity; success answers `?linked=1`.
 *
 * Link start response variant (approved M4.4): the link start answers
 * 302 to Google for browser navigation, or — when the request carries
 * `X-Requested-With: XMLHttpRequest` — 200 `{ authorizationUrl }`, so the
 * SPA can perform the real navigation itself (a fetch cannot read a
 * redirect's Location). The security gates and the transaction are
 * identical for both kinds of client; only the response shape differs.
 */

/** Fixed error codes handed to the frontend via `?auth=` (consumed in M4.4). */
type GoogleErrorCode =
  | 'google-invalid'
  | 'google-cancelled'
  | 'google-failed'
  | 'google-conflict'
  | 'google-unverified'

/** Sign-in start: 10 attempts per 15 minutes per client IP. */
const GOOGLE_START_WINDOW_MS = 15 * 60 * 1000
const GOOGLE_START_MAX_ATTEMPTS = 10

/** Callback: 30 attempts per 15 minutes per client IP (approved limits). */
const GOOGLE_CALLBACK_WINDOW_MS = 15 * 60 * 1000
const GOOGLE_CALLBACK_MAX_ATTEMPTS = 30

/** The one body for a wrong current password at link start (Milestone 4.3). */
const INVALID_PASSWORD_BODY = { error: { message: 'Invalid password' } } as const

/**
 * The one body when discovery fails during an XHR link start (Milestone
 * 4.4): fixed, provider-agnostic, and shaped like every other error —
 * the fetch client would otherwise follow the redirect fallback into the
 * SPA's HTML and lose the message.
 */
const DISCOVERY_FAILED_BODY = {
  error: { message: 'Google sign-in is temporarily unavailable. Please try again later.' },
} as const

/**
 * Fixed provider-agnostic 409 for an already-linked account (Milestone
 * 4.3): states only that linking is unavailable — no googleId value, no
 * email, no provider field (the same session can already see the link
 * state via /me, so nothing new is disclosed).
 */
const ALREADY_LINKED_BODY = { error: { message: 'Account already linked' } } as const

/** OpenID Connect scopes requested (ADR-008). */
const GOOGLE_SCOPE = 'openid email profile'

/**
 * Issued-at acceptance window, in seconds, applied to the ID token's
 * `iat` using the callback's single clock reading. The lower bound is the
 * OIDC Core guidance for acceptable clock skew (600 s); the upper bound
 * (300 s) tolerates modest clock drift between our server and Google
 * while rejecting tokens stamped far in the future. The library only
 * type-checks `iat` — these value bounds are ours (approved decision).
 */
const IAT_MAX_PAST_AGE_SECONDS = 600
const IAT_MAX_FUTURE_SKEW_SECONDS = 300

/** The success landing: fixed frontend root, no parameters. */
function redirectSuccess(res: Response, config: AppConfig): void {
  res.redirect(302, `${config.clientUrl}/`)
}

/** The link success landing: fixed frontend root with `?linked=1`. */
function redirectLinked(res: Response, config: AppConfig): void {
  res.redirect(302, `${config.clientUrl}/?linked=1`)
}

/** The one failure shape: fixed code only — never provider or request data. */
function redirectWithCode(res: Response, config: AppConfig, code: GoogleErrorCode): void {
  res.redirect(302, `${config.clientUrl}/?auth=${code}`)
}

/**
 * Accept a query value only when it is a single plain string. Repeated
 * parameters arrive as arrays and malformed input must never reach the
 * transaction or token machinery.
 */
function singleQueryValue(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

/**
 * The only error fields that may be logged: name, code, message. Verified
 * static (no interpolated tokens, bodies or callback data) across the
 * library's error classes. `cause`, `response`, `error_description and
 * every other property are deliberately omitted — `console.error` on a
 * raw error object would print them.
 */
interface SafeOAuthErrorFields {
  name: string
  code?: string
  message: string
}

function describeOAuthError(error: unknown): SafeOAuthErrorFields {
  if (error instanceof Error) {
    const fields: SafeOAuthErrorFields = { name: error.name, message: error.message }
    if ('code' in error && typeof error.code === 'string') {
      fields.code = error.code
    }
    return fields
  }
  // A thrown non-Error could carry anything — log its shape, never its content.
  return { name: 'UnknownError', message: 'A non-Error value was thrown' }
}

function logOAuthFailure(stage: string, error: unknown): void {
  console.error('[google-oauth]', stage, describeOAuthError(error))
}

/**
 * Map an error from the authorization-code exchange to a fixed code.
 *
 * Known protocol outcomes are classified from the error CLASS and the
 * library's static `code` field only — never from `error_description` or
 * any cause. Programming errors (the library's ERR_* CodedTypeErrors)
 * are rethrown so they surface as 500 instead of a misleading user-facing
 * failure; genuine network failures become `google-failed`.
 */
function googleErrorCodeForGrantError(error: unknown): GoogleErrorCode {
  if (error instanceof AuthorizationResponseError) {
    // The provider sent `error=` on the callback. Read only the protocol
    // code; the accompanying description is never read or logged.
    return error.error === 'access_denied' ? 'google-cancelled' : 'google-failed'
  }
  if (error instanceof ClientError) {
    switch (error.code) {
      // Claim/structure/timestamp failures and rejected algorithms —
      // the callback or ID token is invalid.
      case 'OAUTH_INVALID_RESPONSE':
      case 'OAUTH_JWT_CLAIM_COMPARISON_FAILED':
      case 'OAUTH_JWT_TIMESTAMP_CHECK_FAILED':
      case 'OAUTH_JSON_ATTRIBUTE_COMPARISON_FAILED':
      case 'OAUTH_UNSUPPORTED_OPERATION':
        return 'google-invalid'
      // Everything else (malformed token responses, protocol violations,
      // timeouts) means the exchange with Google failed.
      default:
        return 'google-failed'
    }
  }
  if (error instanceof TypeError) {
    // CodedTypeError carries an ERR_* code and indicates a programming
    // bug — do not mask it as a user-facing failure.
    const code = 'code' in error ? error.code : undefined
    if (typeof code === 'string' && code.startsWith('ERR_')) {
      throw error
    }
    // Plain TypeError from fetch: network-level failure.
    return 'google-failed'
  }
  // ResponseBodyError, WWWAuthenticateChallengeError, DOMException, and
  // anything else thrown by the exchange: failed, logged with safe fields.
  return 'google-failed'
}

export interface GoogleAuthRouterOptions {
  /** Injectable fetch for discovery/token/JWKS; tests pass an offline fixture. */
  fetchFn?: CustomFetch
}

export function createGoogleAuthRouter(
  config: AppConfig,
  options: GoogleAuthRouterOptions = {},
): Router {
  const google = config.google
  if (google === undefined) {
    // createApp only mounts this router when Google is configured; this
    // guard keeps the narrowing honest for any other caller.
    throw new Error('Google sign-in is not configured')
  }

  // Parsed once here (config validation already guaranteed this parses);
  // the callback guard below compares every derived callback URL against
  // this exact origin and pathname before any token exchange.
  const configuredRedirectUrl = new URL(google.redirectUri)
  // Captured as a plain string so the helpers below don't depend on
  // `google`'s narrowing reaching into their own scope.
  const redirectUri = google.redirectUri

  const router = Router()

  const startLimiter = createRateLimiter({
    windowMs: GOOGLE_START_WINDOW_MS,
    max: GOOGLE_START_MAX_ATTEMPTS,
  })
  const linkStartLimiter = createRateLimiter({
    windowMs: GOOGLE_START_WINDOW_MS,
    max: GOOGLE_START_MAX_ATTEMPTS,
  })
  const callbackLimiter = createRateLimiter({
    windowMs: GOOGLE_CALLBACK_WINDOW_MS,
    max: GOOGLE_CALLBACK_MAX_ATTEMPTS,
  })

  // Discovery runs once per router (per app instance); a failure clears
  // the cache so the next attempt retries instead of caching the outage.
  let configurationPromise: Promise<Configuration> | undefined
  const getConfiguration = (): Promise<Configuration> => {
    if (configurationPromise === undefined) {
      configurationPromise = discoverGoogleClient(google, { fetchFn: options.fetchFn }).catch(
        (error: unknown) => {
          configurationPromise = undefined
          throw error
        },
      )
    }
    return configurationPromise
  }

  /**
   * Shared start-step for sign-in and linking: discovery, transaction,
   * authorization URL, session persistence, redirect. Any failure answers
   * with the fixed google-failed redirect (approved M4.2 behavior).
   * `purpose`/`userId` are stored in the transaction so the callback can
   * branch strictly (Milestone 4.3).
   *
   * Response mode (Milestone 4.4, link starts only):
   * - `redirect` (default): the browser follows a 302 to Google.
   * - `json`: answer `200 { authorizationUrl }` instead — a fetch cannot
   *   read a redirect's Location (it arrives as an opaque redirect), so
   *   the SPA needs the URL to perform the real navigation itself.
   *   Discovery failures answer the fixed 503 JSON body rather than the
   *   `?auth=google-failed` redirect, which a fetch would follow into the
   *   SPA's HTML.
   */
  async function beginAuthorization(
    req: Request,
    res: Response,
    purpose: TransactionPurpose,
    userId?: string,
    responseMode: 'redirect' | 'json' = 'redirect',
  ): Promise<void> {
    let configuration: Configuration
    try {
      configuration = await getConfiguration()
    } catch (error) {
      logOAuthFailure('discovery failed', error)
      if (responseMode === 'json') {
        res.status(503).json(DISCOVERY_FAILED_BODY)
        return
      }
      redirectWithCode(res, config, 'google-failed')
      return
    }

    const transaction = await createOAuthTransaction(Date.now(), purpose, userId)
    const authorizationUrl = buildAuthorizationUrl(configuration, {
      redirect_uri: redirectUri,
      scope: GOOGLE_SCOPE,
      state: transaction.state,
      nonce: transaction.nonce,
      code_challenge: transaction.codeChallenge,
      code_challenge_method: 'S256',
    })

    // Persist only when everything is ready to redirect; express-session
    // saves the modified session when the response finishes.
    req.session.oauth = transaction
    if (responseMode === 'json') {
      res.status(200).json({ authorizationUrl: authorizationUrl.toString() })
      return
    }
    res.redirect(302, authorizationUrl.toString())
  }

  /**
   * GET /api/v1/auth/google — begin the sign-in flow.
   * 302 to Google's authorization endpoint | 302 to `?auth=google-failed`
   * when discovery fails | 429 rate limit
   */
  router.get('/google', startLimiter, async (req, res) => {
    await beginAuthorization(req, res, 'sign-in')
  })

  /**
   * POST /api/v1/auth/google/link — begin linking a Google identity to
   * the authenticated account (Milestone 4.3). The body carries ONLY the
   * current password; the identity is the session's user, never a body
   * field (Zod strips injected userId/email).
   * 302 to Google (browser navigation) | 200 `{ authorizationUrl }` when
   * the request carries `X-Requested-With: XMLHttpRequest` (Milestone
   * 4.4 — the SPA navigates itself) | 401 not signed in / wrong password
   * | 409 already linked | 400 malformed body | 403 CSRF | 429 rate limit
   * | 503 fixed JSON body when discovery fails during an XHR start
   */
  router.post('/google/link', linkStartLimiter, async (req, res) => {
    const userId = req.session.userId
    if (userId === undefined) {
      res.status(401).json(UNAUTHENTICATED_BODY)
      return
    }

    const parsed = linkStartSchema.safeParse(req.body)
    if (!parsed.success) {
      res.status(400).json(validationErrorBody(parsed.error))
      return
    }

    const user = await findUserById(userId)
    if (user === null) {
      // Session points at an account that no longer exists.
      res.status(401).json(UNAUTHENTICATED_BODY)
      return
    }
    if (typeof user.googleId === 'string') {
      res.status(409).json(ALREADY_LINKED_BODY)
      return
    }

    // Password proof uses the authenticated account's OWN stored email and
    // hash (unique email ⇒ same account); the id assertion closes the loop.
    const authenticated = await authenticate(user.email, parsed.data.password)
    if (authenticated === null || authenticated._id !== userId) {
      res.status(401).json(INVALID_PASSWORD_BODY)
      return
    }

    // Every gate above runs for both client kinds; only the success and
    // discovery-failure responses differ (approved M4.4 JSON variant).
    const responseMode =
      req.get('X-Requested-With') === 'XMLHttpRequest' ? 'json' : 'redirect'
    await beginAuthorization(req, res, 'link', userId, responseMode)
  })

  /**
   * GET /api/v1/auth/google/callback — Google redirects here with either
   * `code` + `state` or `error` + `state`.
   * 302 to `${clientUrl}/` on success | 302 to `?auth=<fixed code>` on any
   * handled failure | 500 for unexpected/attributable-to-us errors |
   * 429 rate limit
   */
  router.get('/google/callback', callbackLimiter, async (req, res) => {
    // Single clock reading for this callback: transaction expiry and the
    // ID token issued-at bounds both derive from it.
    const now = Date.now()

    const state = singleQueryValue(req.query.state)
    if (state === undefined) {
      redirectWithCode(res, config, 'google-invalid')
      return
    }

    // Consume BEFORE any outcome processing so cancellation, grant
    // failure, conflict and success each burn the transaction exactly
    // once. A state mismatch keeps it (the real callback may still come).
    const transaction = consumeOAuthTransaction(req.session, state, now)
    if (transaction === null) {
      redirectWithCode(res, config, 'google-invalid')
      return
    }

    // M4.3 purpose gate: absent purpose is a legacy M4.2 sign-in; anything
    // unknown or malformed fails closed. A link transaction must also be
    // bound to THIS session's authenticated user — any mismatch answers
    // google-invalid, revealing nothing about the binding.
    const purpose = resolveTransactionPurpose(transaction)
    if (purpose === null) {
      redirectWithCode(res, config, 'google-invalid')
      return
    }
    let linkUserId: string | undefined
    if (purpose === 'link') {
      const candidate = transaction.userId
      if (
        typeof candidate !== 'string' ||
        candidate.length === 0 ||
        candidate !== req.session.userId
      ) {
        redirectWithCode(res, config, 'google-invalid')
        return
      }
      linkUserId = candidate
    }

    const providerError = singleQueryValue(req.query.error)
    if (providerError !== undefined) {
      // User denial or provider-side failure. Only the protocol code is
      // read — never error_description.
      redirectWithCode(
        res,
        config,
        providerError === 'access_denied' ? 'google-cancelled' : 'google-failed',
      )
      return
    }

    const code = singleQueryValue(req.query.code)
    if (code === undefined) {
      redirectWithCode(res, config, 'google-invalid')
      return
    }

    let configuration: Configuration
    try {
      configuration = await getConfiguration()
    } catch (error) {
      logOAuthFailure('discovery failed', error)
      redirectWithCode(res, config, 'google-failed')
      return
    }

    // Base is the configured redirect URI (query/fragment-free by config
    // validation), so the library derives a byte-exact redirect_uri for
    // the token request from this URL.
    const currentUrl = new URL(req.originalUrl, google.redirectUri)

    // Safeguard (M4.2 review): the derived URL must match the configured
    // origin and pathname exactly. A crafted request target (e.g.
    // absolute-form) or an unexpected callback path must fail locally as
    // google-invalid — it never reaches the token exchange.
    if (
      currentUrl.origin !== configuredRedirectUrl.origin ||
      currentUrl.pathname !== configuredRedirectUrl.pathname
    ) {
      redirectWithCode(res, config, 'google-invalid')
      return
    }

    let claims: IDToken | undefined
    try {
      const tokens = await authorizationCodeGrant(configuration, currentUrl, {
        expectedState: state,
        expectedNonce: transaction.nonce,
        pkceCodeVerifier: transaction.codeVerifier,
        idTokenExpected: true,
      })
      claims = tokens.claims()
    } catch (error) {
      logOAuthFailure('authorization code grant failed', error)
      redirectWithCode(res, config, googleErrorCodeForGrantError(error))
      return
    }

    if (claims === undefined) {
      // idTokenExpected was set, so an absent ID token is unexpected.
      redirectWithCode(res, config, 'google-invalid')
      return
    }

    // Issued-at bounds (the library only type-checks iat). The claim is
    // untrusted JSON: re-narrow it at runtime regardless of static types.
    const issuedAt = claims.iat
    if (typeof issuedAt !== 'number' || !Number.isFinite(issuedAt)) {
      redirectWithCode(res, config, 'google-invalid')
      return
    }
    const nowSeconds = now / 1000
    if (
      issuedAt < nowSeconds - IAT_MAX_PAST_AGE_SECONDS ||
      issuedAt > nowSeconds + IAT_MAX_FUTURE_SKEW_SECONDS
    ) {
      redirectWithCode(res, config, 'google-invalid')
      return
    }

    const profile = extractGoogleProfile(claims)
    if (profile === null) {
      redirectWithCode(res, config, 'google-invalid')
      return
    }

    if (linkUserId !== undefined) {
      // M4.3 link branch: same validated profile, link-only resolution —
      // no account creation, no password or provider changes, no session
      // regeneration (the link never alters privilege).
      const outcome = await linkGoogleAccount(linkUserId, profile)
      switch (outcome.status) {
        case 'linked':
          redirectLinked(res, config)
          return
        case 'not-found':
        case 'missing-email':
          redirectWithCode(res, config, 'google-invalid')
          return
        case 'unverified-email':
          redirectWithCode(res, config, 'google-unverified')
          return
        case 'email-mismatch':
        case 'conflict':
          redirectWithCode(res, config, 'google-conflict')
          return
      }
    }

    // Unexpected database errors (including unattributable duplicate-key
    // metadata) propagate to the centralized handler as 500 — they are
    // not OAuth outcomes and nothing authenticates.
    const resolution = await resolveGoogleAccount(profile)

    switch (resolution.status) {
      case 'signed-in':
        await startAuthenticatedSession(req, res, config, resolution.user._id)
        redirectSuccess(res, config)
        return
      case 'invalid-profile':
        redirectWithCode(res, config, 'google-failed')
        return
      case 'unverified-email':
        redirectWithCode(res, config, 'google-unverified')
        return
      case 'email-conflict':
        redirectWithCode(res, config, 'google-conflict')
        return
    }
  })

  return router
}
