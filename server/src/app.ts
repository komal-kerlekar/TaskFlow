import express, { type NextFunction, type Request, type Response } from 'express'
import type { AppConfig } from './config.js'

/** Basic security headers — implemented directly to avoid extra dependencies at this stage. */
function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'no-referrer')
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
export function createApp(config: AppConfig) {
  const app = express()

  // --- Basic security-conscious defaults ---
  app.disable('x-powered-by') // hide the Express fingerprint header
  app.use(securityHeaders)

  // --- Body parsing (JSON), with a small size limit as a basic abuse guard ---
  app.use(express.json({ limit: '10kb' }))

  // --- Health endpoint (prefix confirmed per docs/API_STANDARDS.md §1) ---
  app.get('/api/v1/health', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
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
