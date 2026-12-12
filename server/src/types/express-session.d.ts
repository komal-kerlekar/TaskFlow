import 'express-session'

/**
 * Extra data stored on every session (Milestone 2, Session Infrastructure).
 *
 * `userId` is written when a user logs in (authentication APIs arrive in
 * a later Milestone 2 task). Declaring it here gives `req.session.userId`
 * a real type instead of `any`.
 */
declare module 'express-session' {
  interface SessionData {
    userId?: string
  }
}
