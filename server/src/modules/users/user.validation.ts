import { z } from 'zod'

/**
 * The single definition of email normalization: trimmed and lowercased.
 * The validation schema and every "find user by email" query go through
 * this function, so a mixed-case address always maps to one stored value.
 */
export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase()
}

/**
 * Control characters (newline, tab, null byte, other Cc-category code points)
 * are rejected anywhere in the name; ordinary spaces — including repeated
 * internal ones — remain valid.
 */
export const displayNameSchema = z
  .string()
  .trim()
  .min(2)
  .max(64)
  .refine((value) => !/[\p{Cc}]/u.test(value), {
    message: 'Display name must not contain control characters',
  })

/**
 * Normalize first (so a pasted address like "  Ada@Example.COM  " still
 * validates), then check format and length on the normalized value.
 */
export const emailSchema = z
  .string()
  .transform(normalizeEmail)
  .pipe(z.email().max(254))

/**
 * Passwords are intentionally NOT trimmed: leading/trailing spaces are a
 * valid part of a password. Length bounds both usability and the CPU cost
 * of Argon2 hashing (a very long password must not become a DoS vector).
 */
export const passwordSchema = z.string().min(8).max(128)

export const createUserSchema = z.object({
  displayName: displayNameSchema,
  email: emailSchema,
  password: passwordSchema,
})

export type CreateUserInput = z.infer<typeof createUserSchema>
