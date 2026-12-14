import type { RequestHandler } from 'express'

/**
 * Rate-limiting middleware (Milestone 2.4).
 *
 * A deliberately small fixed-window counter keyed by client IP:
 *
 * - State lives in this closure — one Map per limiter instance. Production
 *   creates a single instance inside createApp (per process); tests build
 *   their own instances, so nothing is shared or reset through module-level
 *   state. Counters can only reset via window expiry or a process restart
 *   (documented limitation: in-memory, per-process).
 * - Every attempt that passes CSRF counts, successes included — the window
 *   measures activity, not failures, so there is no lockout state to
 *   reset or weaken.
 * - Limits are fixed code constants supplied by the auth router; there is
 *   no environment override and no disable flag.
 * - Expired buckets are swept lazily, and a full sweep runs whenever the
 *   map reaches SWEEP_THRESHOLD entries, so memory stays bounded even if
 *   traffic arrives from many short-lived IPs.
 * - Rejections answer 429 with a Retry-After hint (whole seconds left in
 *   the window) and the standard error envelope from docs/API_STANDARDS.md.
 *
 * Keying uses Express's req.ip. Without `trust proxy` that is the raw
 * socket peer, so behind a reverse proxy every client would share one
 * budget — configuring trust proxy is a deployment prerequisite noted in
 * docs/SECURITY.md.
 */

/** Standard rejection body (docs/API_STANDARDS.md §3). */
const REJECTION_BODY = {
  error: { message: 'Too many requests. Please try again later.' },
} as const

/** Map size at which expired buckets are swept, bounding memory. */
const SWEEP_THRESHOLD = 10_000

interface RateLimiterOptions {
  /** Length of the counting window in milliseconds. */
  windowMs: number
  /** Attempts allowed per key per window; the next attempt is rejected. */
  max: number
}

interface Bucket {
  count: number
  /** Epoch milliseconds when this window ends. */
  resetAt: number
}

/**
 * Create a rate limiter for a single route or router.
 *
 * @example
 * const limiter = createRateLimiter({ windowMs: 900_000, max: 10 })
 * router.post('/login', limiter, handler)
 */
export function createRateLimiter(options: RateLimiterOptions): RequestHandler {
  const { windowMs, max } = options
  const buckets = new Map<string, Bucket>()

  return (req, res, next) => {
    const now = Date.now()

    // Bound memory: drop expired buckets before adding a new one once the
    // map is large. (A sweep only removes windows that already ended, so
    // live budgets are never touched.)
    if (buckets.size >= SWEEP_THRESHOLD) {
      for (const [key, bucket] of buckets) {
        if (now >= bucket.resetAt) {
          buckets.delete(key)
        }
      }
    }

    // Express 5 types `req.ip` as possibly undefined; at runtime it is the
    // socket peer. A missing value collapses into one shared bucket, which
    // is the stricter direction — never a bypass.
    const key = req.ip ?? 'unknown-ip'
    let bucket = buckets.get(key)

    // First sighting, or the window has elapsed: start a fresh window.
    if (bucket === undefined || now >= bucket.resetAt) {
      bucket = { count: 0, resetAt: now + windowMs }
      buckets.set(key, bucket)
    }

    bucket.count += 1

    if (bucket.count > max) {
      const retryAfterSeconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))
      res.setHeader('Retry-After', String(retryAfterSeconds))
      res.status(429).json(REJECTION_BODY)
      return
    }

    next()
  }
}
