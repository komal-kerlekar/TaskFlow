import { request as nodeRequest, type IncomingMessage } from 'node:http'
import mongoose from 'mongoose'
import request from 'supertest'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CustomFetch } from 'openid-client'
import { createApp } from '../../src/app.js'
import type { AppConfig } from '../../src/config.js'
import { User, type UserDocument } from '../../src/modules/users/user.model.js'
import {
  clearCollection,
  connectTestDatabase,
  disconnectTestDatabase,
  resolveTestDatabaseUri,
} from '../helpers/test-db.js'
import {
  FIXTURE_GOOGLE_CONFIG,
  buildIdToken,
  createFixtureOidc,
  rogueSigningKey,
  s256Challenge,
  type BuildIdTokenOptions,
  type FixtureOidc,
} from '../helpers/fixture-oidc.js'

/**
 * Google sign-in start + callback tests (Milestone 4.2).
 *
 * Every test runs through the real createApp() pipeline against the
 * offline fixture (injected fetch, locally signed ID tokens) — no live
 * Google requests are possible. Coverage follows the approved plan:
 * transaction lifecycle (one-time, expiry, state mismatch), PKCE
 * correctness, provider cancellation and token-exchange failures, ID
 * token validation (signature, issuer, expiry, issued-at bounds, nonce,
 * algorithm, azp), account resolution (create, sign-in, conflict,
 * unverified, malformed claims), duplicate-key races, session/CSRF
 * regeneration, rate limits, log/redirect redaction, and password-auth
 * regression.
 *
 * Redaction is asserted with sentinel strings: provider descriptions,
 * authorization codes, state, nonce and secrets must appear in neither
 * Location headers nor any console output.
 */

const TEST_SESSION_SECRET = 'vitest-session-secret-fixture-not-a-real-secret-000000'
const TEST_CLIENT_URL = 'http://localhost:5173'
const CSRF_TOKEN_PATTERN = /^[0-9a-f]{64}$/

/** Matches the fixture ID token's default sub claim. */
const GOOGLE_SUB = 'google-sub-fixture-001'
/** Matches the fixture ID token's default email claim. */
const DEFAULT_EMAIL = 'ada.google@example.com'
/** The password format the existing auth tests register with. */
const PASSWORD = 'correct-horse-battery'

/** The one body every unauthenticated /me call must return. */
const GENERIC_UNAUTHENTICATED = { error: { message: 'Authentication required' } }
/** The one body every failed login must return, byte for byte. */
const GENERIC_LOGIN_FAILURE = { error: { message: 'Invalid email or password' } }

type App = ReturnType<typeof createApp>

/** The captured original Model.create used inside one-shot race mocks. */
type CreateImpl = (doc: Record<string, unknown>) => Promise<unknown>

function buildConfig(): AppConfig {
  return {
    port: 0,
    nodeEnv: 'development',
    mongodbUri: resolveTestDatabaseUri(),
    sessionSecret: TEST_SESSION_SECRET,
    clientUrl: TEST_CLIENT_URL,
    google: FIXTURE_GOOGLE_CONFIG,
  }
}

/** Development configuration with Google entirely absent (routes unmounted). */
function buildConfigWithoutGoogle(): AppConfig {
  return {
    port: 0,
    nodeEnv: 'development',
    mongodbUri: resolveTestDatabaseUri(),
    sessionSecret: TEST_SESSION_SECRET,
    clientUrl: TEST_CLIENT_URL,
  }
}

function createTestApp(fixture?: FixtureOidc): App {
  return createApp(buildConfig(), fixture === undefined ? {} : { googleFetchFn: fixture.fetchFn })
}

// --- Session/browser helpers (same conventions as auth.routes.test) ---

function setCookieHeader(res: request.Response): string[] {
  const raw = res.headers['set-cookie'] as unknown as string | string[] | undefined
  if (raw === undefined) {
    return []
  }
  return Array.isArray(raw) ? raw : [raw]
}

/**
 * The `name=value` pair of one cookie from a response.
 *
 * A response can carry the same cookie name twice (the CSRF middleware
 * re-issues the session's current token on every safe request, then a
 * handler may rotate it later in the same response). Browsers apply
 * same-name cookies in order — the last one wins — so this helper takes
 * the last match to mirror real browser behaviour.
 */
function cookiePair(res: request.Response, name: string): string {
  const entries = setCookieHeader(res).filter((cookie) => cookie.startsWith(`${name}=`))
  const entry = entries[entries.length - 1]
  if (!entry) {
    throw new Error(`Expected a ${name} cookie in the response`)
  }
  return entry.split(';')[0]
}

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
async function establishSession(app: App): Promise<Browser> {
  const res = await request(app).get('/api/v1/health')
  expect(res.status).toBe(200)
  return browserFrom(res)
}

function postAuth(
  app: App,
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

/** Parsed session documents currently in the store. */
async function storedSessions(): Promise<Record<string, unknown>[]> {
  const db = mongoose.connection.db
  if (!db) {
    throw new Error('No database connection available')
  }
  const docs = await db.collection('sessions').find({}).toArray()
  return docs.map((doc) => {
    const session = doc.session as string | Record<string, unknown>
    return typeof session === 'string' ? (JSON.parse(session) as Record<string, unknown>) : session
  })
}

/** The pending OAuth transaction of the (single) current session, if any. */
async function storedOauth(): Promise<Record<string, unknown> | undefined> {
  const sessions = await storedSessions()
  return sessions[0]?.oauth as Record<string, unknown> | undefined
}

/**
 * Apply a mutation to the single stored session document. Used to stage
 * race/corruption states that cannot be reached through the public API
 * (e.g. a tampered transaction purpose or a foreign user binding).
 */
async function editStoredSession(
  mutate: (session: Record<string, unknown>) => void,
): Promise<void> {
  const db = mongoose.connection.db
  if (!db) {
    throw new Error('No database connection available')
  }
  const documents = await db.collection('sessions').find({}).toArray()
  expect(documents).toHaveLength(1)
  const record = documents[0]
  const session =
    typeof record.session === 'string'
      ? (JSON.parse(record.session) as Record<string, unknown>)
      : (record.session as Record<string, unknown>)
  mutate(session)
  await db
    .collection('sessions')
    .updateOne({ _id: record._id }, { $set: { session: JSON.stringify(session) } })
}

async function countUsers(): Promise<number> {
  return User.countDocuments()
}

// --- Flow helpers ---

interface StartedFlow {
  browser: Browser
  state: string
  nonce: string
  codeVerifier: string
  location: URL
}

/** Establish a session and perform the start request, returning its outputs. */
async function startFlow(app: App): Promise<StartedFlow> {
  const browser = await establishSession(app)
  const res = await request(app)
    .get('/api/v1/auth/google')
    .set('Cookie', browser.cookieHeader)
    .redirects(0)
  expect(res.status).toBe(302)
  const location = new URL(String(res.headers.location))
  const oauth = await storedOauth()
  if (oauth === undefined) {
    throw new Error('start did not store an OAuth transaction')
  }
  return {
    browser,
    state: location.searchParams.get('state') ?? '',
    nonce: location.searchParams.get('nonce') ?? '',
    codeVerifier: typeof oauth.codeVerifier === 'string' ? oauth.codeVerifier : '',
    location,
  }
}

/** Callback request with the browser's cookies; redirects are never followed. */
function callback(app: App, browser: Browser, query: string): request.Test {
  return request(app)
    .get(`/api/v1/auth/google/callback?${query}`)
    .set('Cookie', browser.cookieHeader)
    .redirects(0)
}

/**
 * Send a GET with an arbitrary request target (e.g. an absolute-form
 * target) that superagent cannot produce. Starts the app on an ephemeral
 * port and resolves once the response has been fully read, so the server
 * can close cleanly.
 */
async function rawGet(
  app: App,
  requestTarget: string,
  cookieHeader: string,
): Promise<IncomingMessage> {
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.once('listening', resolve)
  })
  try {
    const address = server.address()
    if (address === null || typeof address === 'string') {
      throw new Error('expected the ephemeral server to report a TCP address')
    }
    return await new Promise<IncomingMessage>((resolve, reject) => {
      const outbound = nodeRequest(
        {
          host: '127.0.0.1',
          port: address.port,
          method: 'GET',
          path: requestTarget,
          headers: { Cookie: cookieHeader },
          agent: false,
        },
        (response) => {
          response.resume()
          response.on('end', () => resolve(response))
          response.on('error', reject)
        },
      )
      outbound.on('error', reject)
      outbound.end()
    })
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
}

function expectAuthRedirect(res: request.Response, code: string): void {
  expect(res.status).toBe(302)
  expect(res.headers.location).toBe(`${TEST_CLIENT_URL}/?auth=${code}`)
}

function expectSuccessRedirect(res: request.Response): void {
  expect(res.status).toBe(302)
  expect(res.headers.location).toBe(`${TEST_CLIENT_URL}/`)
}

async function expectNotAuthenticated(app: App, browser: Browser): Promise<void> {
  const me = await request(app).get('/api/v1/auth/me').set('Cookie', browser.cookieHeader)
  expect(me.status).toBe(401)
  expect(me.body).toEqual(GENERIC_UNAUTHENTICATED)
}

/** A MongoDB duplicate-key error shaped like the real driver's. */
function duplicateKeyError(keyPattern?: Record<string, number>): Error {
  const error = new Error('E11000 duplicate key error')
  Object.assign(error, { code: 11000 })
  if (keyPattern !== undefined) {
    Object.assign(error, { keyPattern })
  }
  return error
}

// --- Suite lifecycle ---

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

afterEach(() => {
  vi.restoreAllMocks()
})

describe('Google sign-in (Milestone 4.2)', () => {
  describe('GET /api/v1/auth/google (start)', () => {
    it('redirects to Google with state, nonce and S256 PKCE, and stores the transaction', async () => {
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const flow = await startFlow(app)

      expect(`${flow.location.origin}${flow.location.pathname}`).toBe(
        'https://accounts.google.com/o/oauth2/v2/auth',
      )
      expect(flow.location.searchParams.get('response_type')).toBe('code')
      expect(flow.location.searchParams.get('client_id')).toBe(FIXTURE_GOOGLE_CONFIG.clientId)
      expect(flow.location.searchParams.get('scope')).toBe('openid email profile')
      expect(flow.location.searchParams.get('redirect_uri')).toBe(FIXTURE_GOOGLE_CONFIG.redirectUri)
      expect(flow.location.searchParams.get('code_challenge_method')).toBe('S256')

      // The stored transaction is the source of truth the URL must bind to.
      const oauth = await storedOauth()
      expect(oauth?.state).toBe(flow.state)
      expect(oauth?.nonce).toBe(flow.nonce)
      expect(typeof oauth?.createdAt).toBe('number')
      expect(flow.location.searchParams.get('code_challenge')).toBe(s256Challenge(flow.codeVerifier))

      // The client secret must never travel to the browser.
      expect(String(flow.location)).not.toContain(FIXTURE_GOOGLE_CONFIG.clientSecret)
    })

    it('answers ?auth=google-failed when discovery fails, without logging the cause', async () => {
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      const failingFetch: CustomFetch = async () => {
        throw new TypeError('fetch failed')
      }
      const app = createApp(buildConfig(), { googleFetchFn: failingFetch })
      const browser = await establishSession(app)

      const res = await request(app)
        .get('/api/v1/auth/google')
        .set('Cookie', browser.cookieHeader)
        .redirects(0)

      expectAuthRedirect(res, 'google-failed')
      const logged = JSON.stringify(errorSpy.mock.calls)
      expect(logged).toContain('OidcDiscoveryError')
      // The cause chain (network error text) stays out of the logs.
      expect(logged).not.toContain('fetch failed')
    })

    it('replaces a previous pending transaction when started again', async () => {
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const first = await startFlow(app)

      const secondRes = await request(app)
        .get('/api/v1/auth/google')
        .set('Cookie', first.browser.cookieHeader)
        .redirects(0)
      expect(secondRes.status).toBe(302)
      const secondState = new URL(String(secondRes.headers.location)).searchParams.get('state') ?? ''
      expect(secondState).not.toBe(first.state)

      const oauth = await storedOauth()
      expect(oauth?.state).toBe(secondState)

      // The superseded state is rejected outright.
      const stale = await callback(app, first.browser, `code=x&state=${first.state}`)
      expectAuthRedirect(stale, 'google-invalid')
    })

    it('rate limits start attempts to 10 per 15 minutes per IP', async () => {
      const app = createTestApp(createFixtureOidc())

      for (let attempt = 0; attempt < 10; attempt++) {
        const res = await request(app).get('/api/v1/auth/google').redirects(0)
        expect(res.status).toBe(302)
      }

      const blocked = await request(app).get('/api/v1/auth/google').redirects(0)
      expect(blocked.status).toBe(429)
      expect(blocked.body).toEqual({ error: { message: 'Too many requests. Please try again later.' } })
    })
  })

  describe('GET /api/v1/auth/google/callback — request and transaction validation', () => {
    it('rejects a callback without state', async () => {
      const app = createTestApp(createFixtureOidc())
      const browser = await establishSession(app)

      const res = await callback(app, browser, 'code=whatever')

      expectAuthRedirect(res, 'google-invalid')
      await expectNotAuthenticated(app, browser)
    })

    it('rejects a repeated state parameter as malformed', async () => {
      const app = createTestApp(createFixtureOidc())
      const browser = await establishSession(app)

      const res = await callback(app, browser, 'state=aaa&state=bbb&code=x')

      expectAuthRedirect(res, 'google-invalid')
    })

    it('rejects a callback with neither code nor error and consumes the transaction', async () => {
      const app = createTestApp(createFixtureOidc())
      const flow = await startFlow(app)

      const noCode = await callback(app, flow.browser, `state=${flow.state}`)
      expectAuthRedirect(noCode, 'google-invalid')

      // Consumed exactly once: even the well-formed callback finds nothing.
      expect(await storedOauth()).toBeUndefined()
      const replay = await callback(app, flow.browser, `code=x&state=${flow.state}`)
      expectAuthRedirect(replay, 'google-invalid')
      await expectNotAuthenticated(app, flow.browser)
    })

    it('rejects a state mismatch but keeps the transaction for the legitimate callback', async () => {
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const flow = await startFlow(app)

      const mismatch = await callback(
        app,
        flow.browser,
        `code=x&state=${'z'.repeat(flow.state.length)}`,
      )
      expectAuthRedirect(mismatch, 'google-invalid')

      // A mismatch must NOT burn the transaction.
      const kept = await storedOauth()
      expect(kept?.state).toBe(flow.state)

      // The real callback still completes the sign-in.
      fixture.buildTokenIdToken = () => buildIdToken({ nonce: flow.nonce })
      const legitimate = await callback(app, flow.browser, `code=fixture-auth-code&state=${flow.state}`)
      expectSuccessRedirect(legitimate)
    })

    it('rejects a replayed callback after success while the session stays authenticated', async () => {
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const flow = await startFlow(app)
      fixture.buildTokenIdToken = () => buildIdToken({ nonce: flow.nonce })

      const first = await callback(app, flow.browser, `code=fixture-auth-code&state=${flow.state}`)
      expectSuccessRedirect(first)
      const signedIn = browserFrom(first)

      const replay = await callback(app, signedIn, `code=fixture-auth-code&state=${flow.state}`)
      expectAuthRedirect(replay, 'google-invalid')

      const me = await request(app).get('/api/v1/auth/me').set('Cookie', signedIn.cookieHeader)
      expect(me.status).toBe(200)
      expect(await countUsers()).toBe(1)
    })

    it('rejects an expired transaction and clears it', async () => {
      const app = createTestApp(createFixtureOidc())
      const flow = await startFlow(app)

      // Age the stored transaction past the 10-minute TTL.
      const db = mongoose.connection.db
      if (!db) {
        throw new Error('No database connection available')
      }
      const documents = await db.collection('sessions').find({}).toArray()
      expect(documents).toHaveLength(1)
      const record = documents[0]
      const stored =
        typeof record.session === 'string'
          ? (JSON.parse(record.session) as Record<string, unknown>)
          : (record.session as Record<string, unknown>)
      const oauthRecord = stored.oauth as { state: string; createdAt: number }
      oauthRecord.createdAt = Date.now() - (10 * 60 * 1000 + 5000)
      await db
        .collection('sessions')
        .updateOne({ _id: record._id }, { $set: { session: JSON.stringify(stored) } })

      const res = await callback(app, flow.browser, `code=x&state=${flow.state}`)
      expectAuthRedirect(res, 'google-invalid')
      // Expiry clears the stale transaction rather than keeping it.
      expect(await storedOauth()).toBeUndefined()
      await expectNotAuthenticated(app, flow.browser)
    })
  })

  describe('GET /api/v1/auth/google/callback — provider responses', () => {
    it('maps user denial to google-cancelled and consumes the transaction', async () => {
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const flow = await startFlow(app)

      const res = await callback(
        app,
        flow.browser,
        `error=access_denied&error_description=CANCEL_DESCRIPTION_SENTINEL&state=${flow.state}`,
      )

      expectAuthRedirect(res, 'google-cancelled')
      expect(String(res.headers.location)).not.toContain('CANCEL_DESCRIPTION_SENTINEL')
      // No token exchange is attempted for a denial.
      expect(fixture.tokenRequests).toHaveLength(0)

      // Consumed exactly once: replaying the denial finds nothing.
      const replay = await callback(app, flow.browser, `error=access_denied&state=${flow.state}`)
      expectAuthRedirect(replay, 'google-invalid')
      await expectNotAuthenticated(app, flow.browser)
    })

    it('maps other provider errors to google-failed without echoing the description', async () => {
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const flow = await startFlow(app)

      const res = await callback(
        app,
        flow.browser,
        `error=server_error&error_description=PROVIDER_DETAIL_SENTINEL&state=${flow.state}`,
      )

      expectAuthRedirect(res, 'google-failed')
      expect(String(res.headers.location)).not.toContain('PROVIDER_DETAIL_SENTINEL')
      expect(fixture.tokenRequests).toHaveLength(0)

      const replay = await callback(app, flow.browser, `error=server_error&state=${flow.state}`)
      expectAuthRedirect(replay, 'google-invalid')
    })

    it('maps a token-endpoint error response to google-failed and consumes the transaction', async () => {
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const flow = await startFlow(app)
      fixture.tokenFailure = {
        status: 400,
        body: { error: 'invalid_grant', error_description: 'EXCHANGE_DESCRIPTION_SENTINEL' },
      }

      const res = await callback(app, flow.browser, `code=fixture-auth-code&state=${flow.state}`)

      expectAuthRedirect(res, 'google-failed')
      expect(String(res.headers.location)).not.toContain('EXCHANGE_DESCRIPTION_SENTINEL')
      expect(fixture.tokenRequests).toHaveLength(1)

      const replay = await callback(app, flow.browser, `code=fixture-auth-code&state=${flow.state}`)
      expectAuthRedirect(replay, 'google-invalid')
      await expectNotAuthenticated(app, flow.browser)
    })

    it('maps a token-endpoint network failure to google-failed', async () => {
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const flow = await startFlow(app)
      fixture.tokenNetworkError = true

      const res = await callback(app, flow.browser, `code=fixture-auth-code&state=${flow.state}`)

      expectAuthRedirect(res, 'google-failed')
      await expectNotAuthenticated(app, flow.browser)
    })
  })

  describe('GET /api/v1/auth/google/callback — ID token validation', () => {
    /** Run a callback whose ID token was built with the given attack claims. */
    async function callbackWithIdToken(
      claims: Record<string, unknown>,
      options: BuildIdTokenOptions = {},
    ): Promise<{ res: request.Response; app: App; browser: Browser }> {
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const flow = await startFlow(app)
      fixture.buildTokenIdToken = () => buildIdToken({ nonce: flow.nonce, ...claims }, options)
      const res = await callback(app, flow.browser, `code=fixture-auth-code&state=${flow.state}`)
      return { res, app, browser: flow.browser }
    }

    it('rejects an ID token with an invalid signature', async () => {
      const { res, app, browser } = await callbackWithIdToken({}, { signWith: rogueSigningKey() })
      expectAuthRedirect(res, 'google-invalid')
      await expectNotAuthenticated(app, browser)
      expect(await countUsers()).toBe(0)
    })

    it('rejects an ID token from an unexpected issuer', async () => {
      const { res } = await callbackWithIdToken({ iss: 'https://evil.example' })
      expectAuthRedirect(res, 'google-invalid')
      expect(await countUsers()).toBe(0)
    })

    it('rejects an expired ID token', async () => {
      const nowSeconds = Math.floor(Date.now() / 1000)
      const { res } = await callbackWithIdToken({ iat: nowSeconds - 7200, exp: nowSeconds - 3600 })
      expectAuthRedirect(res, 'google-invalid')
      expect(await countUsers()).toBe(0)
    })

    it('rejects an iat older than the 600-second past bound (our check, not the library)', async () => {
      const nowSeconds = Math.floor(Date.now() / 1000)
      const { res } = await callbackWithIdToken({ iat: nowSeconds - 700 })
      expectAuthRedirect(res, 'google-invalid')
      expect(await countUsers()).toBe(0)
    })

    it('rejects an iat more than 300 seconds in the future (our check)', async () => {
      const nowSeconds = Math.floor(Date.now() / 1000)
      const { res } = await callbackWithIdToken({ iat: nowSeconds + 400 })
      expectAuthRedirect(res, 'google-invalid')
      expect(await countUsers()).toBe(0)
    })

    it('rejects a malformed (non-numeric) iat', async () => {
      const { res } = await callbackWithIdToken({ iat: 'not-a-number' })
      expectAuthRedirect(res, 'google-invalid')
      expect(await countUsers()).toBe(0)
    })

    it('rejects an ID token without iat', async () => {
      const { res } = await callbackWithIdToken({ iat: null })
      expectAuthRedirect(res, 'google-invalid')
      expect(await countUsers()).toBe(0)
    })

    it('rejects an ID token with the wrong nonce', async () => {
      const { res } = await callbackWithIdToken({ nonce: 'wrong-nonce-value' })
      expectAuthRedirect(res, 'google-invalid')
      expect(await countUsers()).toBe(0)
    })

    it('rejects an HS256 ID token (unexpected algorithm)', async () => {
      const { res } = await callbackWithIdToken({}, { alg: 'HS256' })
      expectAuthRedirect(res, 'google-invalid')
      expect(await countUsers()).toBe(0)
    })

    it('rejects an unsigned (alg none) ID token', async () => {
      const { res } = await callbackWithIdToken({}, { alg: 'none' })
      expectAuthRedirect(res, 'google-invalid')
      expect(await countUsers()).toBe(0)
    })

    it('rejects a multi-audience ID token without a matching azp', async () => {
      const { res } = await callbackWithIdToken({
        aud: [FIXTURE_GOOGLE_CONFIG.clientId, 'https://other.example'],
        azp: null,
      })
      expectAuthRedirect(res, 'google-invalid')
      expect(await countUsers()).toBe(0)
    })
  })

  describe('GET /api/v1/auth/google/callback — account resolution', () => {
    it('creates a Google account, regenerates the session with fresh CSRF, and lands on the fixed success URL', async () => {
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const flow = await startFlow(app)
      fixture.buildTokenIdToken = () => buildIdToken({ nonce: flow.nonce })

      const res = await callback(app, flow.browser, `code=fixture-auth-code&state=${flow.state}`)
      expectSuccessRedirect(res)

      // The account: Google identity, normalized email, no password.
      const created = await User.findOne({ googleId: GOOGLE_SUB })
      expect(created).not.toBeNull()
      expect(created?.provider).toBe('google')
      expect(created?.email).toBe(DEFAULT_EMAIL)
      expect(created?.displayName).toBe('Ada Google')
      const withPassword = await User.findOne({ googleId: GOOGLE_SUB }).select('+passwordHash')
      expect(withPassword?.passwordHash).toBeUndefined()

      // Session regeneration + fresh CSRF token.
      const signedIn = browserFrom(res)
      expect(signedIn.sidPair).not.toBe(flow.browser.sidPair)
      expect(signedIn.csrfToken).not.toBe(flow.browser.csrfToken)
      expect(signedIn.csrfToken).toMatch(CSRF_TOKEN_PATTERN)
      const sessions = await storedSessions()
      const current = sessions.find((session) => session.csrfToken === signedIn.csrfToken)
      expect(current).toBeDefined()
      expect(current?.userId).toBe(String(created?._id))
      // The pre-sign-in session was destroyed by regeneration.
      expect(sessions.some((session) => session.csrfToken === flow.browser.csrfToken)).toBe(false)

      const me = await request(app).get('/api/v1/auth/me').set('Cookie', signedIn.cookieHeader)
      expect(me.status).toBe(200)
      expect(me.body).toMatchObject({
        email: DEFAULT_EMAIL,
        displayName: 'Ada Google',
        provider: 'google',
        googleId: GOOGLE_SUB,
      })
      expect(me.body).not.toHaveProperty('passwordHash')

      // The token request carried the recorded code, our PKCE verifier,
      // the byte-exact redirect_uri and client authentication.
      expect(fixture.tokenRequests).toHaveLength(1)
      const tokenRequest = fixture.tokenRequests[0]
      expect(tokenRequest.body.grant_type).toBe('authorization_code')
      expect(tokenRequest.body.code).toBe('fixture-auth-code')
      expect(tokenRequest.body.code_verifier).toBe(flow.codeVerifier)
      expect(tokenRequest.body.redirect_uri).toBe(FIXTURE_GOOGLE_CONFIG.redirectUri)
      expect(tokenRequest.body.client_id).toBe(FIXTURE_GOOGLE_CONFIG.clientId)
      expect(tokenRequest.body.client_secret).toBe(FIXTURE_GOOGLE_CONFIG.clientSecret)
      expect(tokenRequest.authorization).toBeNull()
    })

    it('falls back to the email local part when the name claim is missing', async () => {
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const flow = await startFlow(app)
      fixture.buildTokenIdToken = () => buildIdToken({ nonce: flow.nonce, name: null })

      const res = await callback(app, flow.browser, `code=fixture-auth-code&state=${flow.state}`)
      expectSuccessRedirect(res)

      const created = await User.findOne({ googleId: GOOGLE_SUB })
      expect(created?.displayName).toBe('ada.google')
    })

    it('sanitizes a hostile name claim before storing it', async () => {
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const flow = await startFlow(app)
      fixture.buildTokenIdToken = () => buildIdToken({ nonce: flow.nonce, name: 'Ada\nLovelace' })

      const res = await callback(app, flow.browser, `code=fixture-auth-code&state=${flow.state}`)
      expectSuccessRedirect(res)

      const created = await User.findOne({ googleId: GOOGLE_SUB })
      expect(created?.displayName).toBe('AdaLovelace')
    })

    it('signs in an existing Google account, refreshing displayName without touching the email', async () => {
      await User.create({
        displayName: 'Old Name',
        email: 'existing@example.com',
        provider: 'google',
        googleId: GOOGLE_SUB,
      })
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const flow = await startFlow(app)
      fixture.buildTokenIdToken = () => buildIdToken({ nonce: flow.nonce })

      const res = await callback(app, flow.browser, `code=fixture-auth-code&state=${flow.state}`)
      expectSuccessRedirect(res)

      const me = await request(app)
        .get('/api/v1/auth/me')
        .set('Cookie', browserFrom(res).cookieHeader)
      expect(me.status).toBe(200)
      expect(me.body.displayName).toBe('Ada Google')
      // The stored email stays authoritative — never overwritten by Google.
      expect(me.body.email).toBe('existing@example.com')
      expect(await countUsers()).toBe(1)
    })

    it('signs in an existing Google account even when the email and name claims are missing', async () => {
      await User.create({
        displayName: 'Stable Name',
        email: 'stable@example.com',
        provider: 'google',
        googleId: GOOGLE_SUB,
      })
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const flow = await startFlow(app)
      fixture.buildTokenIdToken = () =>
        buildIdToken({ nonce: flow.nonce, email: null, name: null })

      const res = await callback(app, flow.browser, `code=fixture-auth-code&state=${flow.state}`)
      expectSuccessRedirect(res)

      const me = await request(app)
        .get('/api/v1/auth/me')
        .set('Cookie', browserFrom(res).cookieHeader)
      expect(me.status).toBe(200)
      expect(me.body.email).toBe('stable@example.com')
      // No usable name source means the existing display name is kept.
      expect(me.body.displayName).toBe('Stable Name')
    })

    it('rejects a new identity without an email claim (google-failed, nothing created)', async () => {
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const flow = await startFlow(app)
      fixture.buildTokenIdToken = () => buildIdToken({ nonce: flow.nonce, email: null })

      const res = await callback(app, flow.browser, `code=fixture-auth-code&state=${flow.state}`)

      expectAuthRedirect(res, 'google-failed')
      expect(await countUsers()).toBe(0)
      await expectNotAuthenticated(app, flow.browser)
    })

    it('rejects a malformed email claim (google-failed, nothing created)', async () => {
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const flow = await startFlow(app)
      fixture.buildTokenIdToken = () =>
        buildIdToken({ nonce: flow.nonce, email: 'not-an-email-address' })

      const res = await callback(app, flow.browser, `code=fixture-auth-code&state=${flow.state}`)

      expectAuthRedirect(res, 'google-failed')
      expect(await countUsers()).toBe(0)
      await expectNotAuthenticated(app, flow.browser)
    })

    it('rejects an unverified email (google-unverified, nothing created)', async () => {
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const flow = await startFlow(app)
      fixture.buildTokenIdToken = () => buildIdToken({ nonce: flow.nonce, email_verified: false })

      const res = await callback(app, flow.browser, `code=fixture-auth-code&state=${flow.state}`)

      expectAuthRedirect(res, 'google-unverified')
      expect(await countUsers()).toBe(0)
      await expectNotAuthenticated(app, flow.browser)
    })

    it('rejects the string "true" as email_verified (strict boolean check)', async () => {
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const flow = await startFlow(app)
      fixture.buildTokenIdToken = () => buildIdToken({ nonce: flow.nonce, email_verified: 'true' })

      const res = await callback(app, flow.browser, `code=fixture-auth-code&state=${flow.state}`)

      expectAuthRedirect(res, 'google-unverified')
      expect(await countUsers()).toBe(0)
    })

    it('rejects an email already owned by a local account (google-conflict, no session)', async () => {
      await User.create({
        displayName: 'Local Owner',
        email: DEFAULT_EMAIL,
        passwordHash: '$argon2id$v=19$m=4096,t=3,p=1$fixture$salt$hash',
        provider: 'local',
      })
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const flow = await startFlow(app)
      fixture.buildTokenIdToken = () => buildIdToken({ nonce: flow.nonce })

      const res = await callback(app, flow.browser, `code=fixture-auth-code&state=${flow.state}`)

      expectAuthRedirect(res, 'google-conflict')
      await expectNotAuthenticated(app, flow.browser)
      // The local account is untouched and no Google account was created.
      expect(await countUsers()).toBe(1)
      const owner = await User.findOne({ email: DEFAULT_EMAIL })
      expect(owner?.provider).toBe('local')
      expect(owner?.displayName).toBe('Local Owner')
      // The consumed transaction cannot be retried into a session either.
      const replay = await callback(app, flow.browser, `code=fixture-auth-code&state=${flow.state}`)
      expectAuthRedirect(replay, 'google-invalid')
    })

    it('rejects password login for a Google-created account with the generic 401', async () => {
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const flow = await startFlow(app)
      fixture.buildTokenIdToken = () => buildIdToken({ nonce: flow.nonce })

      const res = await callback(app, flow.browser, `code=fixture-auth-code&state=${flow.state}`)
      expectSuccessRedirect(res)
      const signedIn = browserFrom(res)

      const login = await postAuth(app, '/login', signedIn, {
        email: DEFAULT_EMAIL,
        password: PASSWORD,
      })
      expect(login.status).toBe(401)
      expect(login.body).toEqual(GENERIC_LOGIN_FAILURE)
    })
  })

  describe('GET /api/v1/auth/google/callback — duplicate-key races', () => {
    /** Prepare a flow whose next callback will attempt account creation. */
    async function prepareCreationFlow(): Promise<{
      fixture: FixtureOidc
      app: App
      flow: StartedFlow
    }> {
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const flow = await startFlow(app)
      fixture.buildTokenIdToken = () => buildIdToken({ nonce: flow.nonce })
      return { fixture, app, flow }
    }

    it('signs in the racing row when the googleId index fires', async () => {
      const { app, flow } = await prepareCreationFlow()
      const originalCreate = User.create.bind(User) as unknown as CreateImpl
      vi.spyOn(User, 'create').mockImplementationOnce(async (doc: unknown) => {
        await originalCreate({
          ...(doc as Record<string, unknown>),
          displayName: 'Race Winner',
          email: 'race-winner@example.com',
        })
        throw duplicateKeyError({ googleId: 1 })
      })

      const res = await callback(app, flow.browser, `code=fixture-auth-code&state=${flow.state}`)
      expectSuccessRedirect(res)

      // googleId is the primary identity: the winner's row signs in.
      const me = await request(app)
        .get('/api/v1/auth/me')
        .set('Cookie', browserFrom(res).cookieHeader)
      expect(me.status).toBe(200)
      expect(me.body.email).toBe('race-winner@example.com')
      // Display name refreshed from the current token.
      expect(me.body.displayName).toBe('Ada Google')
      expect(await countUsers()).toBe(1)
    })

    it('signs in when the email index fires and the winner carries our googleId', async () => {
      const { app, flow } = await prepareCreationFlow()
      const originalCreate = User.create.bind(User) as unknown as CreateImpl
      vi.spyOn(User, 'create').mockImplementationOnce(async (doc: unknown) => {
        // An identical concurrent request won: same email AND same googleId.
        await originalCreate({ ...(doc as Record<string, unknown>) })
        throw duplicateKeyError({ email: 1 })
      })

      const res = await callback(app, flow.browser, `code=fixture-auth-code&state=${flow.state}`)
      expectSuccessRedirect(res)

      const me = await request(app)
        .get('/api/v1/auth/me')
        .set('Cookie', browserFrom(res).cookieHeader)
      expect(me.status).toBe(200)
      expect(me.body.googleId).toBe(GOOGLE_SUB)
      expect(await countUsers()).toBe(1)
    })

    it('returns google-conflict when the email winner carries a different googleId', async () => {
      const { app, flow } = await prepareCreationFlow()
      const originalCreate = User.create.bind(User) as unknown as CreateImpl
      vi.spyOn(User, 'create').mockImplementationOnce(async (doc: unknown) => {
        await originalCreate({
          ...(doc as Record<string, unknown>),
          googleId: 'some-other-google-subject',
        })
        throw duplicateKeyError({ email: 1 })
      })

      const res = await callback(app, flow.browser, `code=fixture-auth-code&state=${flow.state}`)

      expectAuthRedirect(res, 'google-conflict')
      await expectNotAuthenticated(app, flow.browser)
      expect(await countUsers()).toBe(1)
    })

    it('returns google-conflict when the racing winner vanished (no retry, no auth)', async () => {
      const { app, flow } = await prepareCreationFlow()
      vi.spyOn(User, 'create').mockImplementationOnce(async () => {
        throw duplicateKeyError({ email: 1 })
      })

      const res = await callback(app, flow.browser, `code=fixture-auth-code&state=${flow.state}`)

      expectAuthRedirect(res, 'google-conflict')
      await expectNotAuthenticated(app, flow.browser)
      expect(await countUsers()).toBe(0)
    })

    it('answers 500 and authenticates nothing when duplicate-key metadata is unattributable', async () => {
      const { app, flow } = await prepareCreationFlow()
      vi.spyOn(User, 'create').mockImplementationOnce(async () => {
        // code 11000 but no keyPattern at all — must never authenticate.
        throw duplicateKeyError()
      })

      const res = await callback(app, flow.browser, `code=fixture-auth-code&state=${flow.state}`)

      expect(res.status).toBe(500)
      expect(res.body).toHaveProperty('error.message')
      await expectNotAuthenticated(app, flow.browser)
      expect(await countUsers()).toBe(0)
    })

    it('answers 500 and authenticates nothing for a non-duplicate creation error', async () => {
      const { app, flow } = await prepareCreationFlow()
      vi.spyOn(User, 'create').mockImplementationOnce(async () => {
        throw new Error('database write failed')
      })

      const res = await callback(app, flow.browser, `code=fixture-auth-code&state=${flow.state}`)

      expect(res.status).toBe(500)
      await expectNotAuthenticated(app, flow.browser)
      expect(await countUsers()).toBe(0)
    })
  })

  describe('logging and redirect redaction', () => {
    it('never puts provider descriptions, codes, state, nonce or secrets into redirects or logs', async () => {
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const flow = await startFlow(app)
      fixture.tokenFailure = {
        status: 400,
        body: { error: 'invalid_grant', error_description: 'PROVIDER_SENTINEL_DESCRIPTION' },
      }

      const res = await callback(
        app,
        flow.browser,
        `code=AUTH_CODE_SENTINEL&state=${flow.state}`,
      )
      expectAuthRedirect(res, 'google-failed')

      const location = String(res.headers.location)
      expect(location).not.toContain('PROVIDER_SENTINEL_DESCRIPTION')
      expect(location).not.toContain('AUTH_CODE_SENTINEL')
      expect(location).not.toContain(flow.state)
      expect(location).not.toContain(flow.nonce)
      expect(location).not.toContain(FIXTURE_GOOGLE_CONFIG.clientSecret)

      const errorText = JSON.stringify(errorSpy.mock.calls)
      expect(errorText).toContain('ResponseBodyError')
      expect(errorText).not.toContain('PROVIDER_SENTINEL_DESCRIPTION')
      expect(errorText).not.toContain('AUTH_CODE_SENTINEL')
      expect(errorText).not.toContain(flow.state)
      expect(errorText).not.toContain(flow.nonce)
      expect(errorText).not.toContain(FIXTURE_GOOGLE_CONFIG.clientSecret)

      // Every logged error object exposes ONLY the three safe fields.
      const fieldObjects = errorSpy.mock.calls
        .map((call) => call.find((arg) => typeof arg === 'object' && arg !== null && 'name' in arg))
        .filter((arg) => arg !== undefined)
      expect(fieldObjects.length).toBeGreaterThan(0)
      for (const fields of fieldObjects) {
        const keys = Object.keys(fields as object)
        expect(
          keys.every((key) => key === 'name' || key === 'code' || key === 'message'),
        ).toBe(true)
      }

      // The request logger records the path only — never the query string.
      const logText = JSON.stringify(logSpy.mock.calls)
      expect(logText).not.toContain('AUTH_CODE_SENTINEL')
      expect(logText).not.toContain('PROVIDER_SENTINEL_DESCRIPTION')
    })

    it('keeps OAuth failure output free of claim values on the success path', async () => {
      const errorSpy = vi.spyOn(console, 'error')
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const flow = await startFlow(app)
      fixture.buildTokenIdToken = () => buildIdToken({ nonce: flow.nonce })

      const res = await callback(app, flow.browser, `code=fixture-auth-code&state=${flow.state}`)
      expectSuccessRedirect(res)
      expect(errorSpy).not.toHaveBeenCalled()
    })
  })

  describe('rate limiting — callback', () => {
    it('rate limits callback attempts to 30 per 15 minutes per IP', async () => {
      const app = createTestApp(createFixtureOidc())

      for (let attempt = 0; attempt < 30; attempt++) {
        const res = await request(app).get('/api/v1/auth/google/callback').redirects(0)
        expect(res.status).toBe(302)
        expect(res.headers.location).toBe(`${TEST_CLIENT_URL}/?auth=google-invalid`)
      }

      const blocked = await request(app).get('/api/v1/auth/google/callback').redirects(0)
      expect(blocked.status).toBe(429)
      expect(blocked.body).toEqual({ error: { message: 'Too many requests. Please try again later.' } })
    })
  })

  describe('callback redirect URI safeguard', () => {
    it('rejects an absolute-form request target before any token exchange', async () => {
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const flow = await startFlow(app)
      fixture.buildTokenIdToken = () => buildIdToken({ nonce: flow.nonce })

      const target = `https://evil.example/api/v1/auth/google/callback?code=fixture-auth-code&state=${flow.state}`
      const response = await rawGet(app, target, flow.browser.cookieHeader)

      expect(response.statusCode).toBe(302)
      expect(response.headers.location).toBe(`${TEST_CLIENT_URL}/?auth=google-invalid`)
      expect(fixture.tokenRequests).toHaveLength(0)
      expect(await countUsers()).toBe(0)
    })

    it('rejects a trailing-slash callback path before any token exchange', async () => {
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const flow = await startFlow(app)
      fixture.buildTokenIdToken = () => buildIdToken({ nonce: flow.nonce })

      const res = await request(app)
        .get(`/api/v1/auth/google/callback/?code=fixture-auth-code&state=${flow.state}`)
        .set('Cookie', flow.browser.cookieHeader)
        .redirects(0)

      expectAuthRedirect(res, 'google-invalid')
      expect(fixture.tokenRequests).toHaveLength(0)
      expect(await countUsers()).toBe(0)
    })

    it('rejects a case-variant callback path before any token exchange', async () => {
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const flow = await startFlow(app)
      fixture.buildTokenIdToken = () => buildIdToken({ nonce: flow.nonce })

      const res = await request(app)
        .get(`/API/V1/AUTH/GOOGLE/CALLBACK?code=fixture-auth-code&state=${flow.state}`)
        .set('Cookie', flow.browser.cookieHeader)
        .redirects(0)

      expectAuthRedirect(res, 'google-invalid')
      expect(fixture.tokenRequests).toHaveLength(0)
      expect(await countUsers()).toBe(0)
    })
  })

  describe('disabled Google configuration', () => {
    it('answers the standard 404 for both endpoints when Google is not configured', async () => {
      const app = createApp(buildConfigWithoutGoogle())

      const start = await request(app).get('/api/v1/auth/google').redirects(0)
      expect(start.status).toBe(404)
      expect(start.body).toEqual({ error: { message: 'Not found' } })

      const cb = await request(app)
        .get('/api/v1/auth/google/callback?state=x&code=y')
        .redirects(0)
      expect(cb.status).toBe(404)
      expect(cb.body).toEqual({ error: { message: 'Not found' } })
    })
  })

  describe('existing password auth unaffected', () => {
    it('keeps registration and login working with the Google router mounted', async () => {
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const preSession = await establishSession(app)

      const registerRes = await postAuth(app, '/register', preSession, {
        displayName: 'Reg User',
        email: 'reg.user@example.com',
        password: PASSWORD,
      })
      expect(registerRes.status).toBe(201)

      const registered = browserFrom(registerRes)
      const loginRes = await postAuth(app, '/login', registered, {
        email: 'reg.user@example.com',
        password: PASSWORD,
      })
      expect(loginRes.status).toBe(200)

      // The Google start endpoint still works alongside password auth.
      const startRes = await request(app)
        .get('/api/v1/auth/google')
        .set('Cookie', registered.cookieHeader)
        .redirects(0)
      expect(startRes.status).toBe(302)
      expect(String(startRes.headers.location)).toContain('code_challenge=')
    })
  })
})

// --- Milestone 4.3: explicit Google account linking ---

describe('Google account linking (Milestone 4.3)', () => {
  /** Register a local password account and return its browser session. */
  async function registerLocal(
    app: App,
    email: string = DEFAULT_EMAIL,
  ): Promise<{ browser: Browser; userId: string }> {
    const pre = await establishSession(app)
    const res = await postAuth(app, '/register', pre, {
      displayName: 'Local Ada',
      email,
      password: PASSWORD,
    })
    expect(res.status).toBe(201)
    return { browser: browserFrom(res), userId: String(res.body._id) }
  }

  interface LinkFlow {
    browser: Browser
    userId: string
    state: string
    nonce: string
    location: URL
  }

  /** Register a local account and start linking via POST /google/link. */
  async function startLink(app: App, email: string = DEFAULT_EMAIL): Promise<LinkFlow> {
    const { browser, userId } = await registerLocal(app, email)
    const res = await postAuth(app, '/google/link', browser, { password: PASSWORD }).redirects(0)
    expect(res.status).toBe(302)
    const location = new URL(String(res.headers.location))
    return {
      browser,
      userId,
      state: location.searchParams.get('state') ?? '',
      nonce: location.searchParams.get('nonce') ?? '',
      location,
    }
  }

  /**
   * Stage the conditional-update race deterministically: the update
   * reports "condition failed" (matched 0) — capturing the filter/update
   * it received for assertion — and the attribution re-read returns
   * `reread`. A single request cannot produce real concurrency, so the
   * re-read branches are reached this way. `null` simulates the account
   * vanishing between the update and the re-read.
   */
  function mockConditionFailedUpdate(reread: UserDocument | null): {
    filter?: unknown
    update?: unknown
  } {
    const originalFindById = User.findById.bind(User)
    let calls = 0
    vi.spyOn(User, 'findById').mockImplementation(((id: unknown) => {
      calls += 1
      if (calls === 1) {
        return originalFindById(id as never)
      }
      return Promise.resolve(reread)
    }) as never)
    const captured: { filter?: unknown; update?: unknown } = {}
    vi.spyOn(User, 'updateOne').mockImplementationOnce(
      (async (filter: unknown, update: unknown) => {
        captured.filter = filter
        captured.update = update
        return { acknowledged: true, matchedCount: 0, modifiedCount: 0, upsertedCount: 0 }
      }) as never,
    )
    return captured
  }

  /** Load the fixture account for in-memory mutation in race tests. */
  async function loadFixtureAccount(): Promise<UserDocument> {
    const doc = await User.findOne({ email: DEFAULT_EMAIL })
    if (doc === null) {
      throw new Error('fixture account missing')
    }
    return doc
  }

  describe('POST /api/v1/auth/google/link (start)', () => {
    it('answers 401 without an authenticated session', async () => {
      const app = createTestApp(createFixtureOidc())
      const browser = await establishSession(app)

      const res = await postAuth(app, '/google/link', browser, { password: PASSWORD }).redirects(0)

      expect(res.status).toBe(401)
      expect(res.body).toEqual(GENERIC_UNAUTHENTICATED)
      expect(await storedOauth()).toBeUndefined()
    })

    it('rejects a wrong CSRF token with 403 and stores no transaction', async () => {
      const app = createTestApp(createFixtureOidc())
      const { browser } = await registerLocal(app)

      const res = await postAuth(
        app,
        '/google/link',
        browser,
        { password: PASSWORD },
        'f'.repeat(64),
      ).redirects(0)

      expect(res.status).toBe(403)
      expect(await storedOauth()).toBeUndefined()
    })

    it('answers 409 with a fixed provider-agnostic body when already linked', async () => {
      const app = createTestApp(createFixtureOidc())
      const { browser } = await registerLocal(app)
      await User.updateOne({ email: DEFAULT_EMAIL }, { $set: { googleId: GOOGLE_SUB } })

      const res = await postAuth(app, '/google/link', browser, { password: PASSWORD }).redirects(0)

      expect(res.status).toBe(409)
      // Exact body: no googleId value, no email, no provider field.
      expect(res.body).toEqual({ error: { message: 'Account already linked' } })
      expect(await storedOauth()).toBeUndefined()
    })

    it('answers 400 with field details for a malformed password', async () => {
      const app = createTestApp(createFixtureOidc())
      const { browser } = await registerLocal(app)

      const res = await postAuth(app, '/google/link', browser, { password: 'short' }).redirects(0)

      expect(res.status).toBe(400)
      expect(res.body.error.message).toBe('Invalid request')
      expect(res.body.error.details).toHaveLength(1)
      expect(res.body.error.details[0].path).toBe('password')
      expect(await storedOauth()).toBeUndefined()
    })

    it('answers 401 for a wrong current password and stores no transaction', async () => {
      const app = createTestApp(createFixtureOidc())
      const { browser } = await registerLocal(app)

      const res = await postAuth(app, '/google/link', browser, {
        password: 'not-the-password',
      }).redirects(0)

      expect(res.status).toBe(401)
      expect(res.body).toEqual({ error: { message: 'Invalid password' } })
      expect(await storedOauth()).toBeUndefined()
    })

    it('redirects to Google with state, nonce and S256 PKCE, bound to the session user', async () => {
      const app = createTestApp(createFixtureOidc())
      const { userId, location, state, nonce } = await startLink(app)

      expect(`${location.origin}${location.pathname}`).toBe(
        'https://accounts.google.com/o/oauth2/v2/auth',
      )
      expect(location.searchParams.get('response_type')).toBe('code')
      expect(location.searchParams.get('client_id')).toBe(FIXTURE_GOOGLE_CONFIG.clientId)
      expect(location.searchParams.get('scope')).toBe('openid email profile')
      expect(location.searchParams.get('redirect_uri')).toBe(FIXTURE_GOOGLE_CONFIG.redirectUri)
      expect(location.searchParams.get('code_challenge_method')).toBe('S256')
      expect(String(location)).not.toContain(FIXTURE_GOOGLE_CONFIG.clientSecret)

      const oauth = await storedOauth()
      if (oauth === undefined || typeof oauth.codeVerifier !== 'string') {
        throw new Error('link start did not store an OAuth transaction')
      }
      expect(oauth.purpose).toBe('link')
      expect(oauth.userId).toBe(userId)
      expect(oauth.state).toBe(state)
      expect(oauth.nonce).toBe(nonce)
      expect(location.searchParams.get('code_challenge')).toBe(s256Challenge(oauth.codeVerifier))
    })

    it('answers 200 with the authorization URL for an XHR start, storing the bound transaction', async () => {
      const app = createTestApp(createFixtureOidc())
      const { browser, userId } = await registerLocal(app)

      const res = await postAuth(app, '/google/link', browser, { password: PASSWORD })
        .set('X-Requested-With', 'XMLHttpRequest')
        .redirects(0)

      expect(res.status).toBe(200)
      expect(res.headers.location).toBeUndefined()
      const location = new URL(String(res.body.authorizationUrl))
      expect(`${location.origin}${location.pathname}`).toBe(
        'https://accounts.google.com/o/oauth2/v2/auth',
      )
      expect(location.searchParams.get('redirect_uri')).toBe(FIXTURE_GOOGLE_CONFIG.redirectUri)
      expect(location.searchParams.get('code_challenge_method')).toBe('S256')
      expect(String(location)).not.toContain(FIXTURE_GOOGLE_CONFIG.clientSecret)

      // The transaction is stored exactly as on the 302 path.
      const oauth = await storedOauth()
      if (oauth === undefined || typeof oauth.codeVerifier !== 'string') {
        throw new Error('XHR link start did not store an OAuth transaction')
      }
      expect(oauth.purpose).toBe('link')
      expect(oauth.userId).toBe(userId)
      expect(oauth.state).toBe(location.searchParams.get('state'))
      expect(oauth.nonce).toBe(location.searchParams.get('nonce'))
      expect(location.searchParams.get('code_challenge')).toBe(s256Challenge(oauth.codeVerifier))
    })

    it('answers 503 with a fixed JSON body when discovery fails for an XHR start', async () => {
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      const failingFetch: CustomFetch = async () => {
        throw new TypeError('fetch failed')
      }
      const app = createApp(buildConfig(), { googleFetchFn: failingFetch })
      const { browser } = await registerLocal(app)

      const res = await postAuth(app, '/google/link', browser, { password: PASSWORD })
        .set('X-Requested-With', 'XMLHttpRequest')
        .redirects(0)

      // Never a redirect: the fetch client must get JSON it can display.
      expect(res.status).toBe(503)
      expect(res.headers.location).toBeUndefined()
      expect(res.body).toEqual({
        error: { message: 'Google sign-in is temporarily unavailable. Please try again later.' },
      })
      expect(await storedOauth()).toBeUndefined()
      const logged = JSON.stringify(errorSpy.mock.calls)
      expect(logged).toContain('OidcDiscoveryError')
      expect(logged).not.toContain('fetch failed')
    })

    it('keeps every start gate ahead of the XHR branch (401 for a wrong password)', async () => {
      const app = createTestApp(createFixtureOidc())
      const { browser } = await registerLocal(app)

      const res = await postAuth(app, '/google/link', browser, { password: 'not-the-password' })
        .set('X-Requested-With', 'XMLHttpRequest')
        .redirects(0)

      expect(res.status).toBe(401)
      expect(res.body).toEqual({ error: { message: 'Invalid password' } })
      expect(await storedOauth()).toBeUndefined()
    })

    it('ignores user id and email injected in the body (session is the only identity)', async () => {
      const app = createTestApp(createFixtureOidc())
      const { browser, userId } = await registerLocal(app)

      const res = await postAuth(app, '/google/link', browser, {
        password: PASSWORD,
        userId: 'ffffffffffffffffffffffff',
        email: 'injected.victim@example.com',
      }).redirects(0)

      expect(res.status).toBe(302)
      const oauth = await storedOauth()
      expect(oauth?.purpose).toBe('link')
      expect(oauth?.userId).toBe(userId)
      expect(oauth?.userId).not.toBe('ffffffffffffffffffffffff')
      // The injected identity was never looked up or created.
      expect(await User.findOne({ email: 'injected.victim@example.com' })).toBeNull()
      expect(await countUsers()).toBe(1)
    })

    it('rate limits link attempts to 10 per 15 minutes per IP', async () => {
      const app = createTestApp(createFixtureOidc())
      const { browser } = await registerLocal(app)

      for (let attempt = 0; attempt < 10; attempt++) {
        const res = await postAuth(app, '/google/link', browser, {
          password: 'wrong-password-x',
        }).redirects(0)
        expect(res.status).toBe(401)
      }

      const blocked = await postAuth(app, '/google/link', browser, {
        password: 'wrong-password-x',
      }).redirects(0)
      expect(blocked.status).toBe(429)
      expect(blocked.body).toEqual({ error: { message: 'Too many requests. Please try again later.' } })
    })

    it('answers the standard 404 when Google is not configured', async () => {
      const app = createApp(buildConfigWithoutGoogle())
      const browser = await establishSession(app)

      const res = await postAuth(app, '/google/link', browser, { password: PASSWORD }).redirects(0)

      expect(res.status).toBe(404)
      expect(res.body).toEqual({ error: { message: 'Not found' } })
    })
  })

  describe('callback — link purpose and outcomes', () => {
    it('links the Google identity, keeps the password working, and lands Google sign-in on the same account', async () => {
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const link = await startLink(app)
      fixture.buildTokenIdToken = () => buildIdToken({ nonce: link.nonce })

      const linked = await callback(app, link.browser, `code=fixture-auth-code&state=${link.state}`)
      expect(linked.status).toBe(302)
      expect(linked.headers.location).toBe(`${TEST_CLIENT_URL}/?linked=1`)

      // Linked: googleId set, provider stays local, email untouched. The
      // original session survives (no regeneration on link).
      const me = await request(app)
        .get('/api/v1/auth/me')
        .set('Cookie', link.browser.cookieHeader)
      expect(me.status).toBe(200)
      expect(me.body).toMatchObject({
        email: DEFAULT_EMAIL,
        provider: 'local',
        googleId: GOOGLE_SUB,
      })

      // The link transaction was consumed exactly once (no second exchange).
      const replay = await callback(app, link.browser, `code=fixture-auth-code&state=${link.state}`)
      expectAuthRedirect(replay, 'google-invalid')
      expect(fixture.tokenRequests).toHaveLength(1)

      // Password login still works on the linked account.
      const login = await postAuth(app, '/login', link.browser, {
        email: DEFAULT_EMAIL,
        password: PASSWORD,
      })
      expect(login.status).toBe(200)

      // Google sign-in (primary googleId identity) lands on the SAME account.
      const signInBrowser = browserFrom(login)
      const start2 = await request(app)
        .get('/api/v1/auth/google')
        .set('Cookie', signInBrowser.cookieHeader)
        .redirects(0)
      expect(start2.status).toBe(302)
      const location2 = new URL(String(start2.headers.location))
      fixture.buildTokenIdToken = () =>
        buildIdToken({ nonce: location2.searchParams.get('nonce') ?? '' })
      const signedIn = await callback(
        app,
        signInBrowser,
        `code=fixture-auth-code&state=${location2.searchParams.get('state') ?? ''}`,
      )
      expectSuccessRedirect(signedIn)

      const me2 = await request(app)
        .get('/api/v1/auth/me')
        .set('Cookie', browserFrom(signedIn).cookieHeader)
      expect(me2.status).toBe(200)
      expect(me2.body.email).toBe(DEFAULT_EMAIL)
      expect(await countUsers()).toBe(1)
    })

    it('rejects an unverified email claim (google-unverified, nothing linked)', async () => {
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const link = await startLink(app)
      fixture.buildTokenIdToken = () =>
        buildIdToken({ nonce: link.nonce, email_verified: false })

      const res = await callback(app, link.browser, `code=fixture-auth-code&state=${link.state}`)
      expectAuthRedirect(res, 'google-unverified')

      const owner = await User.findOne({ email: DEFAULT_EMAIL })
      expect(owner?.googleId).toBeUndefined()
      expect(owner?.provider).toBe('local')
    })

    it('rejects a missing email claim (google-invalid, nothing linked)', async () => {
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const link = await startLink(app)
      fixture.buildTokenIdToken = () => buildIdToken({ nonce: link.nonce, email: null })

      const res = await callback(app, link.browser, `code=fixture-auth-code&state=${link.state}`)
      expectAuthRedirect(res, 'google-invalid')

      const owner = await User.findOne({ email: DEFAULT_EMAIL })
      expect(owner?.googleId).toBeUndefined()
    })

    it('rejects a Google identity whose verified email does not match the account (google-conflict)', async () => {
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const link = await startLink(app, 'different.address@example.com')
      fixture.buildTokenIdToken = () => buildIdToken({ nonce: link.nonce })

      const res = await callback(app, link.browser, `code=fixture-auth-code&state=${link.state}`)
      expectAuthRedirect(res, 'google-conflict')

      const owner = await User.findOne({ email: 'different.address@example.com' })
      expect(owner?.googleId).toBeUndefined()
      expect(await countUsers()).toBe(1)
    })

    it('rejects an identity already owned by another account (google-conflict, both unchanged)', async () => {
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      await User.create({
        displayName: 'Other Google Owner',
        email: 'other.owner@example.com',
        provider: 'google',
        googleId: GOOGLE_SUB,
      })
      const link = await startLink(app)
      fixture.buildTokenIdToken = () => buildIdToken({ nonce: link.nonce })

      const res = await callback(app, link.browser, `code=fixture-auth-code&state=${link.state}`)
      expectAuthRedirect(res, 'google-conflict')

      const other = await User.findOne({ googleId: GOOGLE_SUB })
      expect(other?.email).toBe('other.owner@example.com')
      const local = await User.findOne({ email: DEFAULT_EMAIL })
      expect(local?.googleId).toBeUndefined()
      expect(await countUsers()).toBe(2)
    })

    it('rejects a transaction bound to a different user (google-invalid, session intact)', async () => {
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const link = await startLink(app)
      await editStoredSession((session) => {
        const oauth = session.oauth as Record<string, unknown>
        oauth.userId = 'ffffffffffffffffffffffff'
      })
      fixture.buildTokenIdToken = () => buildIdToken({ nonce: link.nonce })

      const res = await callback(app, link.browser, `code=fixture-auth-code&state=${link.state}`)
      expectAuthRedirect(res, 'google-invalid')

      const owner = await User.findOne({ email: DEFAULT_EMAIL })
      expect(owner?.googleId).toBeUndefined()
      // The session stays authenticated (no privilege change).
      const me = await request(app)
        .get('/api/v1/auth/me')
        .set('Cookie', link.browser.cookieHeader)
      expect(me.status).toBe(200)
    })

    it('rejects an unknown transaction purpose (google-invalid) and consumes it', async () => {
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const link = await startLink(app)
      await editStoredSession((session) => {
        const oauth = session.oauth as Record<string, unknown>
        oauth.purpose = 'bogus-purpose'
      })
      fixture.buildTokenIdToken = () => buildIdToken({ nonce: link.nonce })

      const res = await callback(app, link.browser, `code=fixture-auth-code&state=${link.state}`)
      expectAuthRedirect(res, 'google-invalid')

      // Consumed exactly once: replay finds nothing.
      expect(await storedOauth()).toBeUndefined()
      const replay = await callback(app, link.browser, `code=fixture-auth-code&state=${link.state}`)
      expectAuthRedirect(replay, 'google-invalid')
    })

    it('maps provider denial during linking to google-cancelled and consumes the transaction', async () => {
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const link = await startLink(app)

      const res = await callback(app, link.browser, `error=access_denied&state=${link.state}`)
      expectAuthRedirect(res, 'google-cancelled')
      expect(await storedOauth()).toBeUndefined()

      const replay = await callback(app, link.browser, `error=access_denied&state=${link.state}`)
      expectAuthRedirect(replay, 'google-invalid')
    })

    it('never overwrites an existing googleId (already-linked different identity → conflict)', async () => {
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const link = await startLink(app)
      // Another device already attached a different identity meanwhile.
      await User.updateOne(
        { email: DEFAULT_EMAIL },
        { $set: { googleId: 'other-google-subject-999' } },
      )
      fixture.buildTokenIdToken = () => buildIdToken({ nonce: link.nonce })

      const res = await callback(app, link.browser, `code=fixture-auth-code&state=${link.state}`)
      expectAuthRedirect(res, 'google-conflict')

      const owner = await User.findOne({ email: DEFAULT_EMAIL })
      // NOT overwritten with the new GOOGLE_SUB.
      expect(owner?.googleId).toBe('other-google-subject-999')
      expect(await countUsers()).toBe(1)
    })

    it('treats an already-linked identical identity as success (idempotent, no duplicate)', async () => {
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const link = await startLink(app)
      await User.updateOne({ email: DEFAULT_EMAIL }, { $set: { googleId: GOOGLE_SUB } })
      fixture.buildTokenIdToken = () => buildIdToken({ nonce: link.nonce })

      const res = await callback(app, link.browser, `code=fixture-auth-code&state=${link.state}`)
      expect(res.status).toBe(302)
      expect(res.headers.location).toBe(`${TEST_CLIENT_URL}/?linked=1`)
      expect(await countUsers()).toBe(1)
    })

    it('answers google-invalid when the account vanished before the callback', async () => {
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const link = await startLink(app)
      await User.deleteOne({ email: DEFAULT_EMAIL })
      fixture.buildTokenIdToken = () => buildIdToken({ nonce: link.nonce })

      const res = await callback(app, link.browser, `code=fixture-auth-code&state=${link.state}`)
      expectAuthRedirect(res, 'google-invalid')
      expect(await countUsers()).toBe(0)
    })

    it('links via the conditional update when the race resolves the same identity (re-read → success)', async () => {
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const link = await startLink(app)
      const reread = await loadFixtureAccount()
      reread.googleId = GOOGLE_SUB // in-memory only: the racing attempt won
      const captured = mockConditionFailedUpdate(reread)
      fixture.buildTokenIdToken = () => buildIdToken({ nonce: link.nonce })

      const res = await callback(app, link.browser, `code=fixture-auth-code&state=${link.state}`)
      expect(res.status).toBe(302)
      expect(res.headers.location).toBe(`${TEST_CLIENT_URL}/?linked=1`)

      // The update really was conditional (never overwrite) and targeted this user.
      expect(captured.filter).toEqual({ _id: link.userId, googleId: null })
      expect(captured.update).toEqual({ $set: { googleId: GOOGLE_SUB } })
    })

    it('conflicts when the re-read shows a different identity (re-read → conflict)', async () => {
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const link = await startLink(app)
      const reread = await loadFixtureAccount()
      reread.googleId = 'racer-google-subject' // in-memory only: someone else won
      mockConditionFailedUpdate(reread)
      fixture.buildTokenIdToken = () => buildIdToken({ nonce: link.nonce })

      const res = await callback(app, link.browser, `code=fixture-auth-code&state=${link.state}`)
      expectAuthRedirect(res, 'google-conflict')

      const owner = await User.findOne({ email: DEFAULT_EMAIL })
      expect(owner?.googleId).toBeUndefined()
    })

    it('answers google-invalid when the account vanished between update and re-read', async () => {
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const link = await startLink(app)
      mockConditionFailedUpdate(null)
      fixture.buildTokenIdToken = () => buildIdToken({ nonce: link.nonce })

      const res = await callback(app, link.browser, `code=fixture-auth-code&state=${link.state}`)
      expectAuthRedirect(res, 'google-invalid')

      expect(await countUsers()).toBe(1)
    })

    it('maps a googleId duplicate-key race to google-conflict (fail safe, no link)', async () => {
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const link = await startLink(app)
      vi.spyOn(User, 'updateOne').mockRejectedValueOnce(
        duplicateKeyError({ googleId: 1 }) as never,
      )
      fixture.buildTokenIdToken = () => buildIdToken({ nonce: link.nonce })

      const res = await callback(app, link.browser, `code=fixture-auth-code&state=${link.state}`)
      expectAuthRedirect(res, 'google-conflict')

      const owner = await User.findOne({ email: DEFAULT_EMAIL })
      expect(owner?.googleId).toBeUndefined()
    })

    it('answers 500 for unattributable duplicate-key metadata (never links)', async () => {
      const fixture = createFixtureOidc()
      const app = createTestApp(fixture)
      const link = await startLink(app)
      vi.spyOn(User, 'updateOne').mockRejectedValueOnce(duplicateKeyError() as never)
      fixture.buildTokenIdToken = () => buildIdToken({ nonce: link.nonce })

      const res = await callback(app, link.browser, `code=fixture-auth-code&state=${link.state}`)
      expect(res.status).toBe(500)
      expect(res.body.error.message).toBeTruthy()

      const owner = await User.findOne({ email: DEFAULT_EMAIL })
      expect(owner?.googleId).toBeUndefined()
    })
  })
})
