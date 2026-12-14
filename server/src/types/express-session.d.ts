import 'express-session'

/**
 * Extra data stored on every session (Milestone 2, Session Infrastructure).
 *
 * `userId` is written when a user logs in (authentication APIs arrive in
 * a later Milestone 2 task). `csrfToken` is the authoritative CSRF token,
 * generated on the first safe request (Milestone 2, CSRF and CORS).
 * Declaring both here gives `req.session.*` real types instead of `any`.
 */
declare module 'express-session' {
  interface SessionData {
    userId?: string
    csrfToken?: string
  }
}
