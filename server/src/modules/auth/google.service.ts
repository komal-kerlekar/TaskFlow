import { User, type UserDocument } from '../users/user.model.js'
import { toSafeUser, type SafeUser } from '../users/user.service.js'
import { displayNameSchema, emailSchema } from '../users/user.validation.js'

/**
 * Google account resolution (Milestone 4.2).
 *
 * This module turns a *validated* Google ID token into exactly one of four
 * outcomes: sign the identity in, reject it as an unusable profile, reject
 * an unverified email, or reject an email that already belongs to another
 * account. It never creates a password for a Google account.
 *
 * Milestone 4.3 adds `linkGoogleAccount`: attaches a freshly verified
 * Google identity to an existing account through a conditional atomic
 * update that NEVER overwrites an existing googleId — an identical sub is
 * an idempotent success, a different one a conflict, and duplicate-key
 * races resolve fail-safe. Only `googleId` is ever written; provider,
 * email, displayName and passwordHash stay untouched.
 *
 * Security rules encoded here:
 * - Every claim read from the ID token is untrusted JSON until explicitly
 *   narrowed (typeof checks + Zod). `email_verified` must be the boolean
 *   `true` — the string "true" does not count.
 * - `googleId` is the primary identity: an existing Google account signs in
 *   even when the current token carries no usable email claim.
 * - Email checks run only for identities we have never seen, and the
 *   unverified/malformed checks run BEFORE any email lookup so an
 *   attacker cannot use this endpoint to enumerate which addresses exist.
 * - Duplicate-key races are attributed from MongoDB's keyPattern and
 *   resolved conservatively: authentication happens only when the winning
 *   row's Google identity has been re-read and confirmed to be ours.
 *   Unattributable metadata is rethrown (HTTP 500) — never authenticated.
 */

/**
 * The ID token claims this module reads. Everything is `unknown` on
 * purpose: the runtime narrowing below is the only way claims enter the
 * system, regardless of what the library's static types promise.
 */
export interface GoogleIdTokenClaims {
  readonly sub?: unknown
  readonly iat?: unknown
  readonly email?: unknown
  readonly email_verified?: unknown
  readonly name?: unknown
}

/** Explicitly narrowed, trustworthy-shaped profile extracted from the token. */
export interface GoogleProfile {
  /** Google's subject identifier — the primary account identity. */
  sub: string
  /** Normalized email, or null when the claim is missing or malformed. */
  email: string | null
  /** True only when `email_verified === true` (strict boolean). */
  emailVerified: boolean
  /** Raw `name` claim when present; sanitization happens later. */
  name: string | null
}

/** The four outcomes of resolving a Google identity against our database. */
export type GoogleAccountResolution =
  | { status: 'signed-in'; user: SafeUser }
  | { status: 'invalid-profile' }
  | { status: 'unverified-email' }
  | { status: 'email-conflict' }

/**
 * Last-resort display name for a brand-new Google account whose name and
 * email local part are both unusable (approved M4.2 decision).
 */
const FALLBACK_DISPLAY_NAME = 'User'

/**
 * Narrow the ID token's claims into a GoogleProfile.
 *
 * Returns null only when `sub` is missing or not a non-empty string —
 * OIDC requires `sub`, and the library validates it, so this is a
 * defense-in-depth guard. Email normalization reuses the project's single
 * email schema, so a Google address and a registered address always map to
 * the same stored value.
 */
export function extractGoogleProfile(claims: GoogleIdTokenClaims): GoogleProfile | null {
  if (typeof claims.sub !== 'string' || claims.sub.length === 0) {
    return null
  }

  let email: string | null = null
  if (typeof claims.email === 'string') {
    const parsed = emailSchema.safeParse(claims.email)
    if (parsed.success) {
      email = parsed.data
    }
  }

  return {
    sub: claims.sub,
    email,
    emailVerified: claims.email_verified === true,
    name: typeof claims.name === 'string' ? claims.name : null,
  }
}

/**
 * Resolve a Google identity against the user collection.
 *
 * Order matters: googleId first (primary identity, no enumeration risk),
 * then the email gates for identities we have never seen, then creation.
 * The duplicate-key catch closes the check-then-insert race.
 */
export async function resolveGoogleAccount(profile: GoogleProfile): Promise<GoogleAccountResolution> {
  const existing = await User.findOne({ googleId: profile.sub })
  if (existing !== null) {
    return { status: 'signed-in', user: await signInExisting(existing, profile) }
  }

  const email = profile.email
  if (email === null) {
    // Valid token, but no usable email: a new account cannot be created.
    return { status: 'invalid-profile' }
  }
  if (!profile.emailVerified) {
    return { status: 'unverified-email' }
  }

  const emailOwner = await User.findOne({ email })
  if (emailOwner !== null) {
    return { status: 'email-conflict' }
  }

  try {
    const created = await User.create({
      displayName: deriveDisplayName(profile) ?? FALLBACK_DISPLAY_NAME,
      email,
      provider: 'google',
      googleId: profile.sub,
    })
    return { status: 'signed-in', user: toSafeUser(created) }
  } catch (error) {
    return resolveDuplicateKeyRace(profile, email, error)
  }
}

/**
 * Sign an existing account in, refreshing its display name from the
 * current token when Google now provides a usable one.
 *
 * The save is skipped when nothing changed so a routine sign-in never
 * rewrites the document (and never bumps `updatedAt`). The email is
 * deliberately never touched — an existing address stays authoritative.
 */
async function signInExisting(user: UserDocument, profile: GoogleProfile): Promise<SafeUser> {
  const displayName = deriveDisplayName(profile)
  if (displayName !== null && displayName !== user.displayName) {
    user.displayName = displayName
    await user.save()
  }
  return toSafeUser(user)
}

/**
 * Resolve a duplicate-key error raised during account creation.
 *
 * Attribution comes from the error's keyPattern (which unique index
 * fired). Anything unattributable — non-11000 errors, missing or
 * non-object keyPattern, compound or unexpected shapes — is rethrown so
 * the request fails with 500 and no session is established (approved
 * M4.2 clarification: never authenticate unless the Google identity has
 * been independently confirmed).
 */
async function resolveDuplicateKeyRace(
  profile: GoogleProfile,
  email: string,
  error: unknown,
): Promise<GoogleAccountResolution> {
  const kind = classifyDuplicateKeyError(error)
  if (kind === 'unknown') {
    throw error
  }

  if (kind === 'googleId') {
    // Another request created the same Google identity first: re-read the
    // winning row by googleId — that read IS the identity confirmation.
    const racer = await User.findOne({ googleId: profile.sub })
    if (racer === null) {
      // The winner vanished again: fail closed with the conflict path —
      // no retry loop, no authentication (documented limitation).
      return { status: 'email-conflict' }
    }
    return { status: 'signed-in', user: await signInExisting(racer, profile) }
  }

  // kind === 'email': someone else claimed the address first. Only sign in
  // when that row carries OUR googleId (an identical concurrent request
  // won); any other owner is a conflict.
  const racer = await User.findOne({ email })
  if (racer === null) {
    return { status: 'email-conflict' }
  }
  if (racer.googleId === profile.sub) {
    return { status: 'signed-in', user: await signInExisting(racer, profile) }
  }
  return { status: 'email-conflict' }
}

/**
 * What a link attempt resolved to (Milestone 4.3). Every failure variant
 * maps to exactly one of the five fixed redirect codes — no detail
 * crosses the boundary beyond the code itself.
 */
export type GoogleLinkOutcome =
  /** googleId attached, or already attached with the same value. */
  | { status: 'linked' }
  /** The account no longer exists. */
  | { status: 'not-found' }
  /** The verified email claim was absent or malformed. */
  | { status: 'missing-email' }
  /** Google's email is not verified. */
  | { status: 'unverified-email' }
  /** Verified email does not exactly match the account's email. */
  | { status: 'email-mismatch' }
  /** Identity owned by another account, or a different identity raced in. */
  | { status: 'conflict' }

/**
 * Link a freshly verified Google identity to an existing account
 * (Milestone 4.3). The write safety rules, in order:
 *
 * 1. Load the account; gone → `not-found`.
 * 2. Identity pre-read: an existing googleId equal to the new sub is an
 *    idempotent `linked`; a different one is a `conflict` — an observed
 *    identity state is never reinterpreted (M4.2 googleId-primary
 *    ordering), and no gate runs when no write could happen.
 * 3. Fresh-verification gates (only reached when a write is possible):
 *    email present, `email_verified === true`, exact normalized match
 *    with the account's email (Zod normalized the claim, the schema
 *    normalized the stored address — both sides already lowercase).
 * 4. The sub must not already belong to another account → `conflict`.
 * 5. Conditional atomic update `{ _id, googleId: null }` → never
 *    overwrites an identity that arrived between steps 2 and 5.
 * 6. Condition failed (matchedCount 0) → attribution re-read: same sub →
 *    idempotent `linked`; different → `conflict`; gone → `not-found`.
 * 7. Duplicate-key on googleId (the race the pre-reads could not see) →
 *    `conflict`; duplicate-key on email or unknown metadata → rethrown
 *    (HTTP 500, nothing authenticates — email is never written here).
 */
export async function linkGoogleAccount(
  userId: string,
  profile: GoogleProfile,
): Promise<GoogleLinkOutcome> {
  const user = await User.findById(userId)
  if (user === null) {
    return { status: 'not-found' }
  }

  if (typeof user.googleId === 'string') {
    // Never overwrite: identical sub is idempotent success, else conflict.
    return user.googleId === profile.sub ? { status: 'linked' } : { status: 'conflict' }
  }

  const email = profile.email
  if (email === null) {
    return { status: 'missing-email' }
  }
  if (!profile.emailVerified) {
    return { status: 'unverified-email' }
  }
  if (email !== user.email) {
    return { status: 'email-mismatch' }
  }

  const owner = await User.findOne({ googleId: profile.sub })
  if (owner !== null) {
    return String(owner._id) === userId ? { status: 'linked' } : { status: 'conflict' }
  }

  try {
    const update = await User.updateOne(
      { _id: userId, googleId: null },
      { $set: { googleId: profile.sub } },
    )
    if (update.matchedCount === 0) {
      const current = await User.findById(userId)
      if (current === null) {
        return { status: 'not-found' }
      }
      return typeof current.googleId === 'string' && current.googleId === profile.sub
        ? { status: 'linked' }
        : { status: 'conflict' }
    }
    return { status: 'linked' }
  } catch (error) {
    if (classifyDuplicateKeyError(error) === 'googleId') {
      return { status: 'conflict' }
    }
    throw error
  }
}

/**
 * Attribute a MongoDB duplicate-key error to the index that fired.
 *
 * Mirrors the attribution discipline of `isDuplicateEmailError` in
 * user.service, but for both unique indexes Google creation can hit:
 * exactly one key named `googleId` or exactly one key named `email`.
 * Everything else — including compound shapes and absent metadata —
 * classifies as 'unknown' and must never lead to authentication.
 */
function classifyDuplicateKeyError(error: unknown): 'googleId' | 'email' | 'unknown' {
  if (typeof error !== 'object' || error === null) {
    return 'unknown'
  }
  if (!('code' in error) || error.code !== 11000) {
    return 'unknown'
  }
  const keyPattern = 'keyPattern' in error ? error.keyPattern : undefined
  if (typeof keyPattern !== 'object' || keyPattern === null || Array.isArray(keyPattern)) {
    return 'unknown'
  }
  const keys = Object.keys(keyPattern)
  if (keys.length === 1 && keys[0] === 'googleId') {
    return 'googleId'
  }
  if (keys.length === 1 && keys[0] === 'email') {
    return 'email'
  }
  return 'unknown'
}

/**
 * Pick the best available display name: Google's name, then the email
 * local part. Returns null when neither yields a schema-valid value, so
 * the caller can decide between "keep the existing name" (sign-in) and
 * the 'User' fallback (creation).
 */
function deriveDisplayName(profile: GoogleProfile): string | null {
  if (profile.name !== null) {
    const fromName = sanitizeDisplayName(profile.name)
    if (fromName !== null) {
      return fromName
    }
  }
  if (profile.email !== null) {
    const fromEmail = sanitizeDisplayName(emailLocalPart(profile.email))
    if (fromEmail !== null) {
      return fromEmail
    }
  }
  return null
}

/**
 * Sanitize an untrusted name candidate into something displayNameSchema
 * accepts: strip control characters (newlines, tabs, NUL), trim, cap at
 * 64 characters, and drop a high surrogate left dangling by the cap.
 * Returns null when nothing usable remains or the result is shorter
 * than the schema's 2-character minimum.
 */
function sanitizeDisplayName(raw: string): string | null {
  const withoutControl = raw.replace(/\p{Cc}/gu, '')
  const trimmed = withoutControl.trim()
  if (trimmed.length === 0) {
    return null
  }
  let bounded = trimmed.slice(0, 64)
  const lastCodeUnit = bounded.charCodeAt(bounded.length - 1)
  if (lastCodeUnit >= 0xd800 && lastCodeUnit <= 0xdbff) {
    bounded = bounded.slice(0, -1)
  }
  const parsed = displayNameSchema.safeParse(bounded)
  return parsed.success ? parsed.data : null
}

/** The part of a validated email before the "@" (emails always contain one). */
function emailLocalPart(email: string): string {
  const at = email.indexOf('@')
  return at === -1 ? email : email.slice(0, at)
}
