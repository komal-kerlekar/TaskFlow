/**
 * Authentication data shapes shared between the API layer, the Redux store
 * and the auth pages (Milestone 3).
 *
 * These mirror the server contract documented in docs/API_STANDARDS.md §11.
 * The server never returns the password hash (SafeUser), so no password
 * fields exist on the client by design.
 */

/** A provider link on a user account. Google support ships in Milestone 4. */
export type AuthProvider = 'local' | 'google'

/** User object returned by every auth endpoint (server SafeUser, JSON-serialized). */
export interface SafeUser {
  _id: string
  displayName: string
  email: string
  provider: AuthProvider
  /** Only present for Google-linked accounts. */
  googleId?: string
  /** ISO-8601 string after JSON serialization. */
  createdAt: string
  /** ISO-8601 string after JSON serialization. */
  updatedAt: string
}

/** Request body for POST /api/v1/auth/login. */
export interface LoginInput {
  email: string
  password: string
}

/** Request body for POST /api/v1/auth/register. */
export interface RegisterInput {
  displayName: string
  email: string
  password: string
}

/** One field-level validation problem from a 400 response envelope. */
export interface ValidationErrorDetail {
  path: string
  message: string
}
