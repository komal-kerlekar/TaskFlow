import 'express-session'
import type { OAuthTransaction } from '../modules/auth/oauth.transaction.js'

/**
 * Extra data stored on every session (Milestone 2, Session Infrastructure).
 *
 * `userId` is written when a user logs in (authentication APIs arrive in
 * a later Milestone 2 task). `csrfToken` is the authoritative CSRF token,
 * generated on the first safe request (Milestone 2, CSRF and CORS).
 * `oauth` holds the pending Google OAuth transaction (purpose, user
 * binding, state, nonce, PKCE and expiry) created by the start route and
 * consumed exactly once by the callback (Milestones 4.2/4.3).
 * Declaring them here gives `req.session.*` real types instead of `any`.
 */
declare module 'express-session' {
  interface SessionData {
    userId?: string
    csrfToken?: string
    oauth?: OAuthTransaction
  }
}
