import mongoose from 'mongoose'
import request from 'supertest'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../../src/app.js'
import type { AppConfig } from '../../src/config.js'
import { User } from '../../src/modules/users/user.model.js'
import {
  clearCollection,
  connectTestDatabase,
  disconnectTestDatabase,
  resolveTestDatabaseUri,
} from '../helpers/test-db.js'

/**
 * Authentication API tests (Milestone 2.4).
 *
 * Exercised through the real `createApp()` pipeline (logger → security
 * headers → CORS → JSON → session → CSRF → routes), so these tests verify
 * the same middleware order production runs.
 *
 * Fixture rules:
 * - The session secret below is obviously fake and exists only in tests.
 * - All data lives in taskflow_test (guarded by the test-db helpers).
 * - A fresh app is built per test so each test starts with empty
 *   rate-limiter state (state is per-application-instance by design).
 * - Rate-limit cases deliberately send INVALID request bodies: the limiter
 *   runs before the handler, so attempts are still counted — but validation
 *   fails before any Argon2 hashing, keeping those tests cheap.
 * - Only the "valid credentials" paths pay for real Argon2 work.
 */

const TEST_SESSION_SECRET = 'vitest-session-secret-fixture-not-a-real-secret-000000'
const TEST_CLIENT_URL = 'http://localhost:5173'
const CSRF_TOKEN_PATTERN = /^[0-9a-f]{64}$/

/** The one body every failed login must return, byte for byte. */
const GENERIC_LOGIN_FAILURE = { error: { message: 'Invalid email or password' } }
/** The one body every unauthenticated /me call must return. */
const GENERIC_UNAUTHENTICATED = { error: { message: 'Authentication required' } }

const VALID_REGISTER_BODY = {
  displayName: 'Ada Lovelace',
  email: 'ada@example.com',
  password: 'correct-horse-battery',
}

function buildConfig(): AppConfig {
  return {
    port: 0,
    nodeEnv: 'development',
    mongodbUri: resolveTestDatabaseUri(),
    sessionSecret: TEST_SESSION_SECRET,
    clientUrl: TEST_CLIENT_URL,
  }
}

function setCookieHeader(res: request.Response): string[] {
  // Node's HTTP client always exposes the set-cookie header as an array,
  // while the superagent types declare every header value as a string.
  const raw = res.headers['set-cookie'] as unknown as string | string[] | undefined
  if (raw === undefined) {
    return []
  }
  return Array.isArray(raw) ? raw : [raw]
}

/** The `name=value` pair of one cookie from a response. */
function cookiePair(res: request.Response, name: string): string {
  const entry = setCookieHeader(res).find((cookie) => cookie.startsWith(`${name}=`))
  if (!entry) {
    throw new Error(`Expected a ${name} cookie in the response`)
  }
  return entry.split(';')[0]
}

/**
 * The two cookies of a response, as a browser would hold them. Login and
 * registration regenerate the session, so the PRE-login cookies must be
 * replaced by the pairs found in the login/register response.
 */
interface Browser {
  /** `taskflow.sid=<value>` pair. */
  sidPair: string
  /** `taskflow.csrf=<value>` pair. */
  csrfPair: string
  /** The bare CSRF token for the X-CSRF-Token header. */
  csrfToken: string
  /** Both pairs joined for a Cookie header. */
  cookieHeader: string
}

function browserFrom(res: request.Response): Browser {
  const sidPair = cookiePair(res, 'taskflow.sid')
  const csrfPair = cookiePair(res, 'taskflow.csrf')
  return {
    sidPair,
    csrfPair,
    csrfToken: csrfPair.slice('taskflow.csrf='.length),
    cookieHeader: `${sidPair}; ${csrfPair}`,
  }
}

/** Establish an anonymous browser session via the first safe request. */
async function establishSession(app: ReturnType<typeof createApp>): Promise<Browser> {
  const res = await request(app).get('/api/v1/health')
  expect(res.status).toBe(200)
  return browserFrom(res)
}

function postAuth(
  app: ReturnType<typeof createApp>,
  path: string,
  browser: Browser,
  body: unknown,
  csrfToken: string = browser.csrfToken,
): request.Test {
  return request(app)
    .post(`/api/v1/auth${path}`)
    .set('Cookie', browser.cookieHeader)
    .set('X-CSRF-Token', csrfToken)
    .send(body as object)
}

/** Register a fresh account and return the response (auto-login cookies). */
async function register(
  app: ReturnType<typeof createApp>,
  overrides: Record<string, unknown> = {},
): Promise<{ preSession: Browser; res: request.Response }> {
  const preSession = await establishSession(app)
  const res = await postAuth(app, '/register', preSession, { ...VALID_REGISTER_BODY, ...overrides })
  return { preSession, res }
}

/** Parsed session documents currently in the store. */
async function storedSessions(): Promise<Record<string, unknown>[]> {
  const db = mongoose.connection.db
  if (!db) {
    throw new Error('No database connection available')
  }
  const docs = await db.collection('sessions').find({}).toArray()
  return docs.map((doc) => {
    const session = doc.session as string | Record<string, unknown>
    // connect-mongo stores session data as a JSON string by default.
    return typeof session === 'string' ? (JSON.parse(session) as Record<string, unknown>) : session
  })
}

async function sessionCount(): Promise<number> {
  const db = mongoose.connection.db
  if (!db) {
    throw new Error('No database connection available')
  }
  return db.collection('sessions').countDocuments()
}

/** Assert the standard 400 validation envelope with a given field path. */
function expectFieldError(res: request.Response, path: string): void {
  expect(res.status).toBe(400)
  expect(res.body.error.message).toBe('Invalid request')
  expect(Array.isArray(res.body.error.details)).toBe(true)
  const details = res.body.error.details as Array<{ path: string; message: string }>
  const detail = details.find((entry) => entry.path === path)
  expect(detail, `Expected a validation detail for "${path}"`).toBeDefined()
  expect(typeof detail?.message).toBe('string')
}

/** Assert a cleared-cookie Set-Cookie entry (Expires in the past). */
function expectClearedCookie(res: request.Response, name: string): void {
  const entry = setCookieHeader(res).find((cookie) => cookie.startsWith(`${name}=`))
  expect(entry, `Expected a cleared ${name} cookie`).toBeDefined()
  expect(entry).toContain('Expires=Thu, 01 Jan 1970')
}

describe('Authentication APIs', () => {
  beforeAll(async () => {
    await connectTestDatabase()
  })

  afterAll(async () => {
    await disconnectTestDatabase()
  })

  beforeEach(async () => {
    await clearCollection('users')
    await clearCollection('sessions')
  })

  afterEach(async () => {
    await clearCollection('users')
    await clearCollection('sessions')
  })

  describe('POST /api/v1/auth/register', () => {
    it('creates the account, signs the user in, and returns a SafeUser', async () => {
      const app = createApp(buildConfig())
      const { res } = await register(app)

      expect(res.status).toBe(201)
      expect(res.body).toMatchObject({
        email: VALID_REGISTER_BODY.email,
        displayName: VALID_REGISTER_BODY.displayName,
        provider: 'local',
      })
      expect(typeof res.body._id).toBe('string')
      // Never expose credentials.
      expect(res.body).not.toHaveProperty('passwordHash')
      expect(res.body).not.toHaveProperty('password')

      // Auto-login: a fresh session ID and a fresh CSRF token are issued.
      const browser = browserFrom(res)
      expect(browser.csrfToken).toMatch(CSRF_TOKEN_PATTERN)

      // The stored password is an Argon2id hash.
      const stored = await User.findById(res.body._id).select('+passwordHash')
      expect(stored?.passwordHash?.startsWith('$argon2id$')).toBe(true)

      // The session belongs to the new user and carries the new token.
      const sessions = await storedSessions()
      expect(sessions).toHaveLength(1)
      expect(sessions[0].userId).toBe(res.body._id)
      expect(sessions[0].csrfToken).toBe(browser.csrfToken)

      // The auto-login session is immediately usable.
      const me = await request(app).get('/api/v1/auth/me').set('Cookie', browser.cookieHeader)
      expect(me.status).toBe(200)
      expect(me.body._id).toBe(res.body._id)
    })

    it('rejects a duplicate email with 409 regardless of case', async () => {
      const app = createApp(buildConfig())
      const first = await register(app)
      expect(first.res.status).toBe(201)

      // A second browser registers the same address with different casing.
      const second = await register(app, { email: 'ADA@Example.com' })
      expect(second.res.status).toBe(409)
      expect(second.res.body).toEqual({
        error: { message: 'An account with this email already exists' },
      })
      expect(await User.countDocuments()).toBe(1)
    })

    it('rejects a weak password with 400 and field-level details', async () => {
      const app = createApp(buildConfig())
      const { res } = await register(app, { password: 'short' })

      expectFieldError(res, 'password')
      expect(await User.countDocuments()).toBe(0)
    })

    it('rejects a missing displayName with 400 and field-level details', async () => {
      const app = createApp(buildConfig())
      const { res } = await register(app, { displayName: undefined })

      expectFieldError(res, 'displayName')
      expect(await User.countDocuments()).toBe(0)
    })

    it('rejects an invalid email with 400 and field-level details', async () => {
      const app = createApp(buildConfig())
      const { res } = await register(app, { email: 'not-an-email' })

      expectFieldError(res, 'email')
      expect(await User.countDocuments()).toBe(0)
    })

    it('ignores client-supplied identity fields', async () => {
      const app = createApp(buildConfig())
      const { res } = await register(app, {
        userId: 'attacker-chosen-id',
        _id: 'attacker-chosen-id',
        provider: 'google',
        googleId: 'attacker-google-id',
        passwordHash: 'attacker-supplied-hash',
      })

      expect(res.status).toBe(201)
      expect(res.body._id).not.toBe('attacker-chosen-id')
      expect(res.body.provider).toBe('local')
      expect(res.body).not.toHaveProperty('passwordHash')

      const stored = await User.findById(res.body._id)
      expect(stored?.provider).toBe('local')
      expect(stored?.googleId).toBeUndefined()
      expect(stored?.passwordHash).toBeUndefined() // select:false
    })

    it('requires a well-formed CSRF token (403 for missing or wrong tokens)', async () => {
      const app = createApp(buildConfig())
      const browser = await establishSession(app)

      const missing = await request(app)
        .post('/api/v1/auth/register')
        .set('Cookie', browser.cookieHeader)
        .send(VALID_REGISTER_BODY)
      expect(missing.status).toBe(403)

      const wrong = await postAuth(
        app,
        '/register',
        browser,
        VALID_REGISTER_BODY,
        'f'.repeat(64),
      )
      expect(wrong.status).toBe(403)
      expect(await User.countDocuments()).toBe(0)
    })

    it('rate limits registrations per IP — invalid bodies still count', async () => {
      const app = createApp(buildConfig())
      const browser = await establishSession(app)

      // The limiter runs before the handler: these invalid bodies pass CSRF,
      // are counted, then fail validation (no Argon2, no user created).
      for (let attempt = 0; attempt < 10; attempt++) {
        const res = await postAuth(app, '/register', browser, {
          email: 'blocked@example.com',
          password: 'x',
        })
        expect(res.status).toBe(400)
      }

      const blocked = await postAuth(app, '/register', browser, {
        email: 'blocked@example.com',
        password: 'x',
      })
      expect(blocked.status).toBe(429)
      expect(blocked.body).toEqual({
        error: { message: 'Too many requests. Please try again later.' },
      })
      const retryAfter = Number(blocked.headers['retry-after'])
      expect(Number.isInteger(retryAfter)).toBe(true)
      expect(retryAfter).toBeGreaterThanOrEqual(1)
      expect(await User.countDocuments()).toBe(0)
    })
  })

  describe('POST /api/v1/auth/login', () => {
    it('logs in with valid credentials and regenerates session ID and CSRF token', async () => {
      const app = createApp(buildConfig())
      const { res: registered } = await register(app)
      expect(registered.status).toBe(201)

      // A fresh, anonymous browser attempts to log in.
      const preLogin = await establishSession(app)
      const res = await postAuth(app, '/login', preLogin, {
        email: VALID_REGISTER_BODY.email,
        password: VALID_REGISTER_BODY.password,
      })

      expect(res.status).toBe(200)
      expect(res.body).toMatchObject({
        email: VALID_REGISTER_BODY.email,
        displayName: VALID_REGISTER_BODY.displayName,
        provider: 'local',
      })
      expect(res.body).not.toHaveProperty('passwordHash')

      // Session fixation defense: the session ID changes at login...
      const postLogin = browserFrom(res)
      expect(postLogin.sidPair).not.toBe(preLogin.sidPair)
      // ...and the CSRF token is rotated with it.
      expect(postLogin.csrfToken).not.toBe(preLogin.csrfToken)
      expect(postLogin.csrfToken).toMatch(CSRF_TOKEN_PATTERN)

      // The new session is bound to the user and the new token, and the
      // pre-login session no longer exists in the store (regeneration
      // destroyed it — a planted pre-auth session id cannot survive).
      // (The store also still holds the registration-time session from the
      // setup above; this test intentionally never logs that one out.)
      const sessions = await storedSessions()
      const current = sessions.filter((session) => session.csrfToken === postLogin.csrfToken)
      expect(current).toHaveLength(1)
      expect(current[0].userId).toBe(res.body._id)
      expect(sessions.some((session) => session.csrfToken === preLogin.csrfToken)).toBe(false)

      // The rotated cookies work: /me answers with this user.
      const me = await request(app).get('/api/v1/auth/me').set('Cookie', postLogin.cookieHeader)
      expect(me.status).toBe(200)
      expect(me.body._id).toBe(res.body._id)
    })

    it('rejects a wrong password with the generic 401 body', async () => {
      const app = createApp(buildConfig())
      await register(app)

      const browser = await establishSession(app)
      const res = await postAuth(app, '/login', browser, {
        email: VALID_REGISTER_BODY.email,
        password: 'definitely-not-the-password',
      })

      expect(res.status).toBe(401)
      expect(res.body).toEqual(GENERIC_LOGIN_FAILURE)
    })

    it('rejects an unknown email with the byte-identical generic 401 body', async () => {
      const app = createApp(buildConfig())
      const browser = await establishSession(app)
      const res = await postAuth(app, '/login', browser, {
        email: 'nobody@example.com',
        password: 'correct-horse-battery',
      })

      expect(res.status).toBe(401)
      // Identical to the wrong-password body above — no account-existence leak.
      expect(res.body).toEqual(GENERIC_LOGIN_FAILURE)
      expect(JSON.stringify(res.body)).toBe(JSON.stringify(GENERIC_LOGIN_FAILURE))
    })

    it('rejects a passwordless (Google) account with the same generic 401 body', async () => {
      const app = createApp(buildConfig())
      await User.create({
        displayName: 'Grace Hopper',
        email: 'grace@example.com',
        provider: 'google',
        googleId: 'google-fixture-id',
      })

      const browser = await establishSession(app)
      const res = await postAuth(app, '/login', browser, {
        email: 'grace@example.com',
        password: 'correct-horse-battery',
      })

      expect(res.status).toBe(401)
      expect(res.body).toEqual(GENERIC_LOGIN_FAILURE)
    })

    it('rejects invalid login input with 400 and field-level details', async () => {
      const app = createApp(buildConfig())
      const browser = await establishSession(app)

      const shortPassword = await postAuth(app, '/login', browser, {
        email: VALID_REGISTER_BODY.email,
        password: 'x',
      })
      expectFieldError(shortPassword, 'password')

      const missingEmail = await postAuth(app, '/login', browser, {
        password: VALID_REGISTER_BODY.password,
      })
      expectFieldError(missingEmail, 'email')
    })

    it('requires a well-formed CSRF token (403 for missing or wrong tokens)', async () => {
      const app = createApp(buildConfig())
      const browser = await establishSession(app)

      const missing = await request(app)
        .post('/api/v1/auth/login')
        .set('Cookie', browser.cookieHeader)
        .send({ email: VALID_REGISTER_BODY.email, password: VALID_REGISTER_BODY.password })
      expect(missing.status).toBe(403)

      const wrong = await postAuth(
        app,
        '/login',
        browser,
        { email: VALID_REGISTER_BODY.email, password: VALID_REGISTER_BODY.password },
        'f'.repeat(64),
      )
      expect(wrong.status).toBe(403)
    })

    it('invalidates the pre-login CSRF token after rotation', async () => {
      const app = createApp(buildConfig())
      await register(app)

      const preLogin = await establishSession(app)
      const res = await postAuth(app, '/login', preLogin, {
        email: VALID_REGISTER_BODY.email,
        password: VALID_REGISTER_BODY.password,
      })
      expect(res.status).toBe(200)
      const postLogin = browserFrom(res)

      // The old token no longer matches the rotated session's token.
      const replay = await postAuth(
        app,
        '/logout',
        postLogin,
        {},
        preLogin.csrfToken,
      )
      expect(replay.status).toBe(403)
    })

    it('rate limits login attempts per IP — invalid bodies still count', async () => {
      const app = createApp(buildConfig())
      const browser = await establishSession(app)

      // Missing fields fail validation in the handler (no Argon2 work), but
      // the limiter runs first and counts every one of these attempts.
      for (let attempt = 0; attempt < 10; attempt++) {
        const res = await postAuth(app, '/login', browser, {})
        expect(res.status).toBe(400)
      }

      const blocked = await postAuth(app, '/login', browser, {})
      expect(blocked.status).toBe(429)
      expect(blocked.body).toEqual({
        error: { message: 'Too many requests. Please try again later.' },
      })
      const retryAfter = Number(blocked.headers['retry-after'])
      expect(Number.isInteger(retryAfter)).toBe(true)
      expect(retryAfter).toBeGreaterThanOrEqual(1)
    })

    it('does not let CSRF-rejected requests consume the login budget', async () => {
      const app = createApp(buildConfig())
      const browser = await establishSession(app)

      // Eleven requests without a token: all rejected by CSRF, none reach
      // the router-level limiter (middleware order: CSRF → routes).
      for (let attempt = 0; attempt < 11; attempt++) {
        const res = await request(app)
          .post('/api/v1/auth/login')
          .set('Cookie', browser.cookieHeader)
          .send({})
        expect(res.status).toBe(403)
      }

      // A properly signed request still gets its full budget.
      const counted = await postAuth(app, '/login', browser, {})
      expect(counted.status).toBe(400)
    })
  })

  describe('POST /api/v1/auth/logout', () => {
    it('destroys the session, clears both cookies, and invalidates the old pair', async () => {
      const app = createApp(buildConfig())
      const { res: registered } = await register(app)
      expect(registered.status).toBe(201)
      const browser = browserFrom(registered)

      const res = await postAuth(app, '/logout', browser, {})
      expect(res.status).toBe(204)
      expect(res.text).toBe('')

      // Both cookies are explicitly expired...
      expectClearedCookie(res, 'taskflow.sid')
      expectClearedCookie(res, 'taskflow.csrf')
      // ...and nothing re-sets the session cookie after the clear.
      const sidEntries = setCookieHeader(res).filter((entry) => entry.startsWith('taskflow.sid='))
      for (const entry of sidEntries) {
        expect(entry.startsWith('taskflow.sid=;')).toBe(true)
      }

      // The session document is gone from the store.
      expect(await sessionCount()).toBe(0)

      // The old pair no longer authenticates anything.
      const me = await request(app).get('/api/v1/auth/me').set('Cookie', browser.cookieHeader)
      expect(me.status).toBe(401)
      const replay = await postAuth(app, '/login', browser, {
        email: VALID_REGISTER_BODY.email,
        password: VALID_REGISTER_BODY.password,
      })
      expect(replay.status).toBe(403)
    })

    it('destroys an anonymous session too', async () => {
      const app = createApp(buildConfig())
      const browser = await establishSession(app)
      expect(await sessionCount()).toBe(1)

      const res = await postAuth(app, '/logout', browser, {})
      expect(res.status).toBe(204)
      expect(await sessionCount()).toBe(0)
    })
  })

  describe('GET /api/v1/auth/me', () => {
    it('returns the current user for an authenticated session', async () => {
      const app = createApp(buildConfig())
      const { res: registered } = await register(app)
      const browser = browserFrom(registered)

      const res = await request(app).get('/api/v1/auth/me').set('Cookie', browser.cookieHeader)

      expect(res.status).toBe(200)
      expect(res.body).toMatchObject({
        email: VALID_REGISTER_BODY.email,
        displayName: VALID_REGISTER_BODY.displayName,
        provider: 'local',
      })
      expect(res.body).not.toHaveProperty('passwordHash')
    })

    it('returns 401 without a session', async () => {
      const app = createApp(buildConfig())

      const res = await request(app).get('/api/v1/auth/me')

      expect(res.status).toBe(401)
      expect(res.body).toEqual(GENERIC_UNAUTHENTICATED)
    })

    it('returns 401 and cleans up when the account no longer exists', async () => {
      const app = createApp(buildConfig())
      const { res: registered } = await register(app)
      const browser = browserFrom(registered)

      // The account is deleted while the session still points at it.
      await User.deleteOne({ _id: registered.body._id })

      const res = await request(app).get('/api/v1/auth/me').set('Cookie', browser.cookieHeader)

      expect(res.status).toBe(401)
      expect(res.body).toEqual(GENERIC_UNAUTHENTICATED)
      // The stale session is destroyed and its cookie expired.
      expect(await sessionCount()).toBe(0)
      expectClearedCookie(res, 'taskflow.sid')
    })
  })
})
