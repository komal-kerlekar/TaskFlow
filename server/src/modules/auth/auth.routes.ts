import { Router, type Request, type Response } from 'express'
import { z } from 'zod'
import type { AppConfig } from '../../config.js'
import {
  CSRF_COOKIE_NAME,
  generateCsrfToken,
  issueCsrfCookie,
} from '../../middleware/csrf.js'
import { createRateLimiter } from '../../middleware/rate-limit.js'
import { authenticate } from './auth.service.js'
import { loginSchema } from './auth.validation.js'
import {
  createUser,
  DuplicateEmailError,
  findUserById,
  type SafeUser,
} from '../users/user.service.js'

/**
 * Authentication APIs (Milestone 2.4): /api/v1/auth/register, /login,
 * /logout, /me — mounted by createApp AFTER the global CSRF middleware,
 * so every unsafe request here already carries a valid token.
 *
 * Security invariants (docs/SECURITY.md §2, ADR-010):
 * - Identity lives only in the server-side session (`req.session.userId`).
 *   Request bodies and headers never carry a trusted user id or auth state;
 *   Zod strips unknown fields from input before anything is persisted.
 * - Login and registration regenerate the session ID before writing any
 *   privilege (session-fixation defense) and issue a fresh CSRF token so a
 *   pre-login token cannot survive the privilege change.
 * - Logout destroys the session document and expires both cookies; a
 *   destroyed pair can no longer authenticate or pass CSRF.
 * - Failed logins always return the same generic 401 body (unknown email,
 *   wrong password, and passwordless accounts are indistinguishable).
 * - Responses only ever carry SafeUser data — never password hashes or
 *   session internals.
 *
 * Rate limiting (approved M2.4 decision): in-memory fixed-window counters
 * created per router instance (one per createApp — production builds one
 * app per process, so counters live for the process lifetime and are
 * never shared across instances). The limiters run at route level, AFTER
 * the global CSRF middleware: rejected (tokenless) requests do not
 * consume budget, while every request that reaches these handlers does —
 * successes included. See rate-limit.ts for storage details.
 */

/** Login: 10 attempts per 15 minutes per client IP. */
const LOGIN_WINDOW_MS = 15 * 60 * 1000
const LOGIN_MAX_ATTEMPTS = 10

/** Registration: 10 attempts per hour per client IP. */
const REGISTER_WINDOW_MS = 60 * 60 * 1000
const REGISTER_MAX_ATTEMPTS = 10

/** The one body every failed login returns (docs/API_STANDARDS.md §11). */
const LOGIN_FAILURE_BODY = { error: { message: 'Invalid email or password' } } as const

/**
 * The one body every unauthenticated /me-style call returns. Exported in
 * Milestone 4.3 so the Google link start endpoint answers identically.
 */
export const UNAUTHENTICATED_BODY = { error: { message: 'Authentication required' } } as const

/**
 * Standard 400 body with field-level details (approved M2.4 decision):
 * `{ error: { message, details: [{ path, message }] } }`.
 * Exported in Milestone 4.3 for the link start endpoint's validation.
 */
export function validationErrorBody(error: z.ZodError): {
  error: { message: string; details: Array<{ path: string; message: string }> }
} {
  return {
    error: {
      message: 'Invalid request',
      details: error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    },
  }
}

/**
 * Replace the current session with a brand-new one (session-fixation
 * defense). express-session swaps `req.session` to the fresh session
 * before the callback runs, so callers set privileges AFTER awaiting this.
 */
function regenerateSession(req: Request): Promise<void> {
  return new Promise((resolve, reject) => {
    req.session.regenerate((err) => {
      if (err) {
        reject(err)
      } else {
        resolve()
      }
    })
  })
}

/** Remove the current session from the store (logout / stale sessions). */
function destroySession(req: Request): Promise<void> {
  return new Promise((resolve, reject) => {
    req.session.destroy((err) => {
      if (err) {
        reject(err)
      } else {
        resolve()
      }
    })
  })
}

/**
 * Expire both authentication cookies. The session-cookie name must match
 * middleware/session.ts; the CSRF cookie name comes from csrf.ts.
 * Matching path/SameSite/Secure options keep the expiry identical to how
 * the cookie was originally set.
 */
function clearAuthCookies(res: Response, config: AppConfig): void {
  const secure = config.nodeEnv === 'production'
  res.clearCookie('taskflow.sid', { path: '/', httpOnly: true, sameSite: 'lax', secure })
  res.clearCookie(CSRF_COOKIE_NAME, { path: '/', httpOnly: false, sameSite: 'lax', secure })
}

/**
 * Shared post-credential step for login AND registration: regenerate the
 * session, then write the fresh privileges and a fresh CSRF token
 * (approved M2.4 decision — registration auto-login follows the exact
 * same lifecycle as login). Exported in Milestone 4.2 so the Google OIDC
 * callback reuses the identical session-fixation protection.
 */
export async function startAuthenticatedSession(
  req: Request,
  res: Response,
  config: AppConfig,
  userId: string,
): Promise<void> {
  await regenerateSession(req)
  req.session.userId = userId
  const token = generateCsrfToken()
  req.session.csrfToken = token
  issueCsrfCookie(res, token, config)
}

export function createAuthRouter(config: AppConfig): Router {
  const router = Router()

  const registerLimiter = createRateLimiter({
    windowMs: REGISTER_WINDOW_MS,
    max: REGISTER_MAX_ATTEMPTS,
  })
  const loginLimiter = createRateLimiter({
    windowMs: LOGIN_WINDOW_MS,
    max: LOGIN_MAX_ATTEMPTS,
  })

  /**
   * POST /api/v1/auth/register — create a local account and sign in
   * (auto-login, approved M2.4 decision).
   * 201 SafeUser | 400 details | 403 CSRF | 409 duplicate | 429 rate limit
   */
  router.post('/register', registerLimiter, async (req, res) => {
    let user: SafeUser
    try {
      // Validation, normalization, hashing, and insert live in the user
      // service; unknown input fields are stripped by the schema.
      user = await createUser(req.body)
    } catch (error) {
      if (error instanceof z.ZodError) {
        res.status(400).json(validationErrorBody(error))
        return
      }
      if (error instanceof DuplicateEmailError) {
        res.status(409).json({ error: { message: error.message } })
        return
      }
      throw error // unexpected → centralized error handler (500)
    }

    await startAuthenticatedSession(req, res, config, user._id)
    res.status(201).json(user)
  })

  /**
   * POST /api/v1/auth/login — verify credentials and establish a session.
   * 200 SafeUser | 400 details | 401 generic | 403 CSRF | 429 rate limit
   */
  router.post('/login', loginLimiter, async (req, res) => {
    const parsed = loginSchema.safeParse(req.body)
    if (!parsed.success) {
      res.status(400).json(validationErrorBody(parsed.error))
      return
    }

    // authenticate() returns null for every failure mode — unknown email,
    // wrong password, passwordless account — so the 401 below is uniform.
    const user = await authenticate(parsed.data.email, parsed.data.password)
    if (user === null) {
      res.status(401).json(LOGIN_FAILURE_BODY)
      return
    }

    await startAuthenticatedSession(req, res, config, user._id)
    res.status(200).json(user)
  })

  /**
   * POST /api/v1/auth/logout — destroy the session and expire cookies.
   * 204 No Content (approved M2.4 decision) | 403 CSRF
   * Idempotent for the caller's state: a missing or already-dead session
   * still answers 204; an invalid CSRF token is still rejected first.
   */
  router.post('/logout', async (req, res) => {
    await destroySession(req)
    clearAuthCookies(res, config)
    res.status(204).end()
  })

  /**
   * GET /api/v1/auth/me — resolve the current user from the session only.
   * 200 SafeUser | 401 (no session, or the account no longer exists)
   */
  router.get('/me', async (req, res) => {
    const userId = req.session.userId
    if (userId === undefined) {
      res.status(401).json(UNAUTHENTICATED_BODY)
      return
    }

    const user = await findUserById(userId)
    if (user === null) {
      // The account was deleted while the session still pointed at it:
      // destroy the stale session and expire its cookie so the browser
      // stops presenting a dead identity.
      await destroySession(req)
      clearAuthCookies(res, config)
      res.status(401).json(UNAUTHENTICATED_BODY)
      return
    }

    res.status(200).json(user)
  })

  return router
}
