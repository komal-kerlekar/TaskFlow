import type { RequestHandler } from 'express'
import type { AppConfig } from '../config.js'

/** Methods the API exposes (explicit — never a wildcard). */
const ALLOWED_METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']

/**
 * Request headers the frontend needs: JSON bodies, the CSRF token, and the
 * XHR marker that selects the Google link start's JSON response (Milestone
 * 4.4 — without it a cross-origin preflight would block that request).
 */
const ALLOWED_REQUEST_HEADERS = ['Content-Type', 'X-CSRF-Token', 'X-Requested-With']

/** Preflight cache lifetime in seconds (10 minutes). */
const PREFLIGHT_MAX_AGE_SECONDS = 600

/**
 * Build the restricted CORS middleware.
 *
 * Policy — one approved origin, no exceptions:
 * - `CLIENT_URL` (validated at startup) is the only origin that receives
 *   `Access-Control-Allow-Origin`. It is echoed exactly — never `*`, and
 *   unapproved origins are NOT reflected; they simply receive no CORS
 *   headers, so the browser blocks their response access.
 * - `Access-Control-Allow-Credentials: true` is set only for the approved
 *   origin, because the architecture relies on cookies (session + CSRF).
 * - Preflight `OPTIONS` requests (those carrying
 *   `Access-Control-Request-Method`) are answered here with 204 and never
 *   reach session or CSRF middleware; approved origins additionally get
 *   the explicit method/header lists.
 * - Every response carries `Vary: Origin` so caches can never mix
 *   responses across origins.
 *
 * CORS is not a CSRF defense: it constrains which sites a BROWSER may
 * read responses from; state-changing requests are still protected by the
 * CSRF middleware, which runs independently afterwards.
 *
 * Note: requests are never rejected based on Origin — a non-browser
 * client can send any Origin header anyway; the headers only steer the
 * browser. Session cookies carry `SameSite=Lax` as the actual
 * cross-site request barrier.
 */
export function createCorsMiddleware(config: AppConfig): RequestHandler {
  return (req, res, next) => {
    const requestOrigin = req.headers.origin
    const isApprovedOrigin = requestOrigin !== undefined && requestOrigin === config.clientUrl

    // Caches must never serve an approved-origin response to another origin.
    res.setHeader('Vary', 'Origin')

    if (isApprovedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', config.clientUrl)
      res.setHeader('Access-Control-Allow-Credentials', 'true')
    }

    const isPreflight =
      req.method === 'OPTIONS' && req.headers['access-control-request-method'] !== undefined

    if (isPreflight) {
      if (isApprovedOrigin) {
        res.setHeader('Access-Control-Allow-Methods', ALLOWED_METHODS.join(', '))
        res.setHeader('Access-Control-Allow-Headers', ALLOWED_REQUEST_HEADERS.join(', '))
        res.setHeader('Access-Control-Max-Age', String(PREFLIGHT_MAX_AGE_SECONDS))
      }
      // 204 either way: without the CORS headers above, an unapproved
      // origin's browser still fails the preflight.
      res.status(204).end()
      return
    }

    next()
  }
}
