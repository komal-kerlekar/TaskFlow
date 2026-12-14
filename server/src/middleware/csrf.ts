import { randomBytes, timingSafeEqual } from 'node:crypto'
import type { RequestHandler, Response } from 'express'
import type { AppConfig } from '../config.js'

/** Name of the readable cookie that mirrors the session token to frontend JS. */
export const CSRF_COOKIE_NAME = 'taskflow.csrf'

/** Request header the frontend must send with every unsafe request. */
const CSRF_HEADER_NAME = 'x-csrf-token'

/** Token entropy: 32 random bytes → 64 hexadecimal characters. */
const CSRF_TOKEN_BYTES = 32

/** The exact shape every token must have before any comparison runs. */
const CSRF_TOKEN_PATTERN = /^[0-9a-f]{64}$/

/** HTTP methods that cannot change state and therefore need no token. */
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/** Cookie max-age: 7 days, in milliseconds (mirrors the session cookie). */
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000

/** Rejection body, shaped per docs/API_STANDARDS.md §3. */
const REJECTION = { error: { message: 'CSRF token missing or invalid' } } as const

/** Generate a cryptographically secure token (32 bytes of randomness). */
export function generateCsrfToken(): string {
  return randomBytes(CSRF_TOKEN_BYTES).toString('hex')
}

/**
 * Set the readable CSRF cookie for a token.
 *
 * Shared by the safe-request path in the middleware below and by the
 * login/registration handlers (Milestone 2.4), which rotate the token and
 * must re-issue the cookie with identical options — one definition means
 * the two paths can never drift apart.
 */
export function issueCsrfCookie(res: Response, token: string, config: AppConfig): void {
  res.cookie(CSRF_COOKIE_NAME, token, {
    httpOnly: false, // frontend JavaScript must read it
    secure: config.nodeEnv === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: SEVEN_DAYS_MS,
  })
}

/** True only for a string of exactly 64 lowercase hexadecimal characters. */
export function isWellFormedCsrfToken(value: unknown): value is string {
  return typeof value === 'string' && CSRF_TOKEN_PATTERN.test(value)
}

/**
 * Constant-time string comparison for CSRF tokens.
 *
 * `crypto.timingSafeEqual` throws when the buffers differ in length, so
 * token formats and lengths are validated first; malformed or mismatched
 * input returns `false` instead of crashing. For equal-length, well-formed
 * tokens the comparison itself never short-circuits on the first
 * differing byte.
 */
export function timingSafeStringEqual(a: string, b: string): boolean {
  if (!isWellFormedCsrfToken(a) || !isWellFormedCsrfToken(b) || a.length !== b.length) {
    return false
  }
  return timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'))
}

/**
 * Build the CSRF middleware.
 *
 * Design (double-submit style with a server-side authority):
 * - The authoritative token lives in the server-side session
 *   (`req.session.csrfToken`), generated on the first safe request of a
 *   session and preserved afterwards.
 * - The same value is mirrored into a readable (non-HTTP-only) cookie
 *   named `taskflow.csrf`, because frontend JavaScript must read it to
 *   echo it back in the `X-CSRF-Token` header. The cookie is transport
 *   only — it is never trusted as proof; the header is always compared
 *   against the SESSION value with a timing-safe comparison.
 * - Safe methods (GET/HEAD/OPTIONS) never require a token; they ensure
 *   one exists so clients can obtain it without holding one themselves.
 * - Unsafe methods (POST/PUT/PATCH/DELETE) require a well-formed header
 *   that matches the session token; anything else is rejected with 403.
 *
 * Lifecycle: the token dies with the session (logout destroys both). It
 * is regenerated together with `req.session.regenerate()` at login and
 * registration (Milestone 2.4) so a pre-login token cannot survive a
 * privilege change.
 *
 * The cookie is re-set on every safe request: harmless, and it self-heals
 * if the browser lost it, without needing cookie parsing middleware.
 */
export function createCsrfProtection(config: AppConfig): RequestHandler {
  return (req, res, next) => {
    if (SAFE_METHODS.has(req.method)) {
      let token = req.session.csrfToken
      if (!isWellFormedCsrfToken(token)) {
        token = generateCsrfToken()
        req.session.csrfToken = token
      }
      issueCsrfCookie(res, token, config)
      next()
      return
    }

    // Unsafe method: the session must already hold a usable token.
    const sessionToken = req.session.csrfToken
    if (!isWellFormedCsrfToken(sessionToken)) {
      res.status(403).json(REJECTION)
      return
    }

    // Duplicate headers arrive joined as one string and fail the format
    // check below; anything non-string is treated as missing.
    const rawHeader = req.headers[CSRF_HEADER_NAME]
    const headerToken = typeof rawHeader === 'string' ? rawHeader : undefined

    // Format first (never feed malformed input to timingSafeEqual), then
    // the constant-time comparison against the authoritative session value.
    if (!isWellFormedCsrfToken(headerToken) || !timingSafeStringEqual(headerToken, sessionToken)) {
      res.status(403).json(REJECTION)
      return
    }

    next()
  }
}
