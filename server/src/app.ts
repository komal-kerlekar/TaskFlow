import express, { type NextFunction, type Request, type Response } from 'express'
import type { CustomFetch } from 'openid-client'
import type { AppConfig } from './config.js'
import { getDatabaseStatus } from './db.js'
import { createCorsMiddleware } from './middleware/cors.js'
import { createCsrfProtection } from './middleware/csrf.js'
import { createSessionMiddleware } from './middleware/session.js'
import { createAuthRouter } from './modules/auth/auth.routes.js'
import { createGoogleAuthRouter } from './modules/auth/google.routes.js'
import { createWorkspaceRouter } from './modules/workspaces/workspace.routes.js'

/**
 * Optional injection points for tests (Milestone 4.2). Production calls
 * `createApp(config)` and uses the platform's global fetch.
 */
export interface AppDeps {
  /** Offline fetch implementation for Google OIDC discovery/token/JWKS. */
  googleFetchFn?: CustomFetch
}

/** Basic security headers — implemented directly to avoid extra dependencies at this stage. */
function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'no-referrer')
  next()
}

/** One line per completed request: method, path (never the query string), status, duration. */
function requestLogger(req: Request, res: Response, next: NextFunction): void {
  const start = performance.now()
  res.on('finish', () => {
    const durationMs = (performance.now() - start).toFixed(1)
    console.log(`[http] ${req.method} ${req.path} ${res.statusCode} ${durationMs} ms`)
  })
  next()
}

/** Return a safe HTTP status for an unknown error value (defaults to 500). */
function getErrorStatus(err: unknown): number {
  if (typeof err === 'object' && err !== null && 'status' in err) {
    const { status } = err as { status: unknown }
    if (typeof status === 'number' && status >= 400 && status <= 599) {
      return status
    }
  }
  return 500
}

/**
 * Build the Express application (middleware + routes + error handling).
 * This file never calls listen() — see server.ts for startup.
 */
export function createApp(config: AppConfig, deps: AppDeps = {}) {
  const app = express()

  // --- Request logging (first, so every request — including errors — is logged) ---
  app.use(requestLogger)

  // --- Basic security-conscious defaults ---
  app.disable('x-powered-by') // hide the Express fingerprint header
  app.use(securityHeaders)

  // --- CORS (Milestone 2): restricted to CLIENT_URL; answers preflight
  // OPTIONS here so it short-circuits before body parsing and sessions ---
  app.use(createCorsMiddleware(config))

  // --- Body parsing (JSON), with a small size limit as a basic abuse guard ---
  app.use(express.json({ limit: '10kb' }))

  // --- Sessions: server-side state in MongoDB, hardened cookie (Milestone 2) ---
  app.use(createSessionMiddleware(config))

  // --- CSRF (Milestone 2): session-bound tokens; needs the session above,
  // and must run before every route so no unsafe request skips it ---
  app.use(createCsrfProtection(config))

  // --- Authentication APIs (Milestone 2.4): after CSRF (unsafe auth
  // requests carry a token) and before health/404 ---
  app.use('/api/v1/auth', createAuthRouter(config))

  // --- Google sign-in (Milestone 4.2): mounted only when GOOGLE_*
  // configuration exists. In development without configuration the
  // routes do not exist at all and answer the standard 404 below ---
  if (config.google !== undefined) {
    app.use('/api/v1/auth', createGoogleAuthRouter(config, { fetchFn: deps.googleFetchFn }))
  }

  // --- Workspace APIs (Phase 5, Milestone 5.1): mounted like the auth
  // routers, AFTER CSRF (unsafe requests carry a token) and before
  // health/404. Every /:id route runs behind requireWorkspace(...) so
  // membership and role are checked before the handler (§13) ---
  app.use('/api/v1/workspaces', createWorkspaceRouter())

  // --- Health endpoint (prefix confirmed per docs/API_STANDARDS.md §1; behavior in §5) ---
  app.get('/api/v1/health', (_req, res) => {
    const database = getDatabaseStatus()
    const databaseHealthy = database === 'connected'
    res.status(databaseHealthy ? 200 : 503).json({
      status: databaseHealthy ? 'ok' : 'unavailable',
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
      database: { status: database },
    })
  })

  // --- Not-found handler: reached only when no route above matched ---
  app.use((_req, res) => {
    res.status(404).json({ error: { message: 'Not found' } })
  })

  // --- Centralized error handler: Express recognizes it by its 4 arguments ---
  // Must be registered last, after all routes and regular middleware.
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      // Response already streaming — hand the error to Express's default handler.
      next(err)
      return
    }

    // Full details are logged server-side only.
    console.error('[error]', err)

    const status = getErrorStatus(err)
    // 5xx details are hidden from clients in production.
    const message =
      status >= 500 && config.nodeEnv === 'production'
        ? 'Internal server error'
        : err instanceof Error
          ? err.message
          : 'Something went wrong'

    res.status(status).json({ error: { message } })
  })

  return app
}
