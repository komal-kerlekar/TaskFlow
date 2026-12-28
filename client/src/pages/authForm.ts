import type { RejectedAuthError } from '../store/authSlice.ts'
import type { LoginInput, RegisterInput } from '../types/auth.ts'

/**
 * Shared validation and error-presentation logic for the login and
 * registration forms (Milestone 3 Phase 4).
 *
 * The rules mirror the server's Zod schemas exactly (server
 * user.validation.ts / auth.validation.ts), so what the form accepts is
 * what the API accepts:
 * - email: trimmed + lowercased first, then format, max 254;
 * - password: raw string, 8–128 characters — NOT trimmed, spaces count;
 * - display name: trimmed, 2–64 characters, no control characters.
 *
 * All of it is pure functions: form values and errors stay component-local,
 * and nothing here holds state or touches Redux.
 */

/** Form fields that can carry a validation message. */
export type AuthFieldName = 'displayName' | 'email' | 'password'

/** Field-level messages keyed by form field; an empty object means valid. */
export type FieldErrors = Partial<Record<AuthFieldName, string>>

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const CONTROL_CHARACTERS = /[\p{Cc}]/u

const EMAIL_REQUIRED = 'Enter your email address.'
const EMAIL_INVALID = 'Enter a valid email address.'
const EMAIL_TOO_LONG = 'Email must be 254 characters or fewer.'
const DISPLAY_NAME_REQUIRED = 'Enter your display name.'
const DISPLAY_NAME_TOO_SHORT = 'Display name must be at least 2 characters.'
const DISPLAY_NAME_TOO_LONG = 'Display name must be 64 characters or fewer.'
const DISPLAY_NAME_CONTROL_CHARS = 'Display name must not contain control characters.'
const PASSWORD_REQUIRED = 'Enter your password.'
const PASSWORD_TOO_SHORT = 'Password must be at least 8 characters.'
const PASSWORD_TOO_LONG = 'Password must be 128 characters or fewer.'

/**
 * Email: validate the normalized (trimmed) value, exactly like the server —
 * a pasted "  Ada@Example.COM  " must pass here too.
 */
function validateEmail(value: string): string | undefined {
  const trimmed = value.trim()
  if (trimmed === '') return EMAIL_REQUIRED
  if (trimmed.length > 254) return EMAIL_TOO_LONG
  if (!EMAIL_PATTERN.test(trimmed)) return EMAIL_INVALID
  return undefined
}

/**
 * Password bounds: checked on the RAW value on purpose — the server does
 * not trim passwords either, so spaces are part of the secret.
 */
function validatePassword(value: string): string | undefined {
  if (value === '') return PASSWORD_REQUIRED
  if (value.length < 8) return PASSWORD_TOO_SHORT
  if (value.length > 128) return PASSWORD_TOO_LONG
  return undefined
}

/** Display name: trimmed, 2–64 characters, no control characters. */
function validateDisplayName(value: string): string | undefined {
  const trimmed = value.trim()
  if (trimmed === '') return DISPLAY_NAME_REQUIRED
  if (trimmed.length < 2) return DISPLAY_NAME_TOO_SHORT
  if (trimmed.length > 64) return DISPLAY_NAME_TOO_LONG
  if (CONTROL_CHARACTERS.test(trimmed)) return DISPLAY_NAME_CONTROL_CHARS
  return undefined
}

/** Client-side pre-check for the sign-in form (server stays the authority). */
export function validateLoginForm(values: LoginInput): FieldErrors {
  const errors: FieldErrors = {}
  const emailError = validateEmail(values.email)
  if (emailError !== undefined) errors.email = emailError
  const passwordError = validatePassword(values.password)
  if (passwordError !== undefined) errors.password = passwordError
  return errors
}

/** Client-side pre-check for the registration form (server stays the authority). */
export function validateRegisterForm(values: RegisterInput): FieldErrors {
  const errors: FieldErrors = {}
  const displayNameError = validateDisplayName(values.displayName)
  if (displayNameError !== undefined) errors.displayName = displayNameError
  const emailError = validateEmail(values.email)
  if (emailError !== undefined) errors.email = emailError
  const passwordError = validatePassword(values.password)
  if (passwordError !== undefined) errors.password = passwordError
  return errors
}

/**
 * Client-side pre-check for a lone password field (Google account link
 * form, Milestone 4.4). Same server-mirrored bounds as the other forms;
 * the server stays the authority.
 */
export function validatePasswordField(value: string): string | undefined {
  return validatePassword(value)
}

/** Human-readable wait derived from the Retry-After header (whole seconds). */
export function formatRetryAfter(seconds: number): string {
  if (seconds < 60) return `${seconds} second${seconds === 1 ? '' : 's'}`
  const minutes = Math.ceil(seconds / 60)
  return `${minutes} minute${minutes === 1 ? '' : 's'}`
}

/** What a failed submission should show on the form. */
export interface AuthErrorDisplay {
  /** Field-level messages (from 400 `details`); empty when form-level. */
  fieldErrors: FieldErrors
  /** Form-level message (401/409/429/network/…); null when field-level. */
  formError: string | null
}

const NETWORK_ERROR_MESSAGE = "We couldn't reach TaskFlow. Check your connection and try again."
const GENERIC_ERROR_MESSAGE = 'Something went wrong. Please try again.'

const KNOWN_FIELDS = new Set<string>(['displayName', 'email', 'password'])

function isAuthFieldName(value: string): value is AuthFieldName {
  return KNOWN_FIELDS.has(value)
}

/**
 * Turns a thunk rejection payload into what the form should show:
 * - HTTP 400 → field-level messages from `details` (server Zod messages);
 * - HTTP 429 → the server message plus the Retry-After wait when sent;
 * - other HTTP errors (401 invalid credentials, 409 duplicate email, 5xx)
 *   → the server's user-facing message as-is;
 * - network failure (no status) → a generic connection message.
 */
export function describeAuthError(payload: RejectedAuthError | undefined): AuthErrorDisplay {
  if (payload === undefined) {
    return { fieldErrors: {}, formError: GENERIC_ERROR_MESSAGE }
  }
  if (payload.status === undefined) {
    return { fieldErrors: {}, formError: NETWORK_ERROR_MESSAGE }
  }
  if (payload.status === 400 && payload.details !== undefined && payload.details.length > 0) {
    const fieldErrors: FieldErrors = {}
    for (const detail of payload.details) {
      if (isAuthFieldName(detail.path)) {
        fieldErrors[detail.path] = detail.message
      }
    }
    if (Object.keys(fieldErrors).length > 0) {
      return { fieldErrors, formError: null }
    }
    return { fieldErrors: {}, formError: payload.message }
  }
  if (payload.status === 429 && payload.retryAfter !== undefined) {
    return {
      fieldErrors: {},
      formError: `${payload.message} Try again in ${formatRetryAfter(payload.retryAfter)}.`,
    }
  }
  return { fieldErrors: {}, formError: payload.message }
}
