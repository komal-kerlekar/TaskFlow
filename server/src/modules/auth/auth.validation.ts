import { z } from 'zod'
import { emailSchema, passwordSchema } from '../users/user.validation.js'

/**
 * Login input (Milestone 2.4).
 *
 * Reuses the exact same email and password schemas as registration, so
 * both endpoints agree on normalization and bounds: a password shorter
 * than 8 or longer than 128 characters is rejected as malformed input
 * (HTTP 400 with field details) before any Argon2 work happens. Because
 * registration enforces the same bounds, no real account can hold a
 * password that login would reject.
 */
export const loginSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
})

export type LoginInput = z.infer<typeof loginSchema>

/**
 * Google account linking start input (Milestone 4.3).
 *
 * The ONLY body field is the current password of the already-authenticated
 * account: identity never comes from the request (it comes from the
 * session), and Zod strips any injected userId/email before anything is
 * read. The password bounds match registration/login, so a malformed
 * password is a 400 before any Argon2 work.
 */
export const linkStartSchema = z.object({
  password: passwordSchema,
})
