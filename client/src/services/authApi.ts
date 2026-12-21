import { request } from './api.ts'
import type { LoginInput, RegisterInput, SafeUser } from '../types/auth.ts'

/**
 * Authentication endpoint functions (docs/API_STANDARDS.md §11).
 *
 * One function per server endpoint, all delegating to the shared `request`
 * wrapper for cookies, CSRF headers and error envelopes. Plain functions —
 * RTK Query stays deferred until Phase 5–6 (PHASE_0_FINAL_DECISIONS.md §6).
 */

/** POST /api/v1/auth/register — creates the account and starts a session (auto-login). */
export function register(input: RegisterInput): Promise<SafeUser> {
  return request<SafeUser>('/auth/register', { method: 'POST', body: input })
}

/** POST /api/v1/auth/login — starts a server-side session. */
export function login(input: LoginInput): Promise<SafeUser> {
  return request<SafeUser>('/auth/login', { method: 'POST', body: input })
}

/** POST /api/v1/auth/logout — destroys the session (204 No Content). */
export function logout(): Promise<undefined> {
  return request<undefined>('/auth/logout', { method: 'POST' })
}

/** GET /api/v1/auth/me — returns the session's user or 401 when unauthenticated. */
export function me(): Promise<SafeUser> {
  return request<SafeUser>('/auth/me')
}
