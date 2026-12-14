import express from 'express'
import mongoose from 'mongoose'
import request from 'supertest'
import { timingSafeEqual } from 'node:crypto'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../../src/app.js'
import type { AppConfig } from '../../src/config.js'
import { createCsrfProtection } from '../../src/middleware/csrf.js'
import { createSessionMiddleware } from '../../src/middleware/session.js'
import {
  clearCollection,
  connectTestDatabase,
  disconnectTestDatabase,
  resolveTestDatabaseUri,
} from '../helpers/test-db.js'

/**
 * CSRF protection tests (Milestone 2, CSRF and CORS).
 *
 * The session-stored token is authoritative; the readable `taskflow.csrf`
 * cookie only transports it to frontend JavaScript. Unsafe requests must
 * present the token in the `X-CSRF-Token` header.
 *
 * The fixture secret below is obviously fake and exists only in tests.
 *
 * `node:crypto` is partially mocked so tests can observe whether the
 * timing-safe comparison ran (and with which inputs). The mock delegates
 * to the real implementation, so behavior is unchanged; calls are then
 * attributed by token length (64 hex characters) because other components
 * in the process (cookie signature checks) also use timingSafeEqual.
 */
vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:crypto')>()
  return { ...actual, timingSafeEqual: vi.fn(actual.timingSafeEqual) }
})

const TEST_SESSION_SECRET = 'vitest-session-secret-fixture-not-a-real-secret-000000'
const TEST_CLIENT_URL = 'http://localhost:5173'
const CSRF_TOKEN_PATTERN = /^[0-9a-f]{64}$/

function buildConfig(nodeEnv: 'development' | 'production'): AppConfig {
  return {
    port: 0,
    nodeEnv,
    mongodbUri: resolveTestDatabaseUri(),
    sessionSecret: TEST_SESSION_SECRET,
    clientUrl: TEST_CLIENT_URL,
  }
}

/**
 * A minimal app with session + CSRF middleware and probe routes. It
 * deliberately avoids the real app so CSRF behavior can be observed in
 * isolation; the real app's auth endpoints (which mount after this
 * middleware) are covered in tests/auth/auth.routes.test.ts. Both use the
 * same exported factories createApp uses.
 */
function createProbeApp(nodeEnv: 'development' | 'production' = 'development'): express.Express {
  const config = buildConfig(nodeEnv)
  const app = express()
  app.use(createSessionMiddleware(config))
  app.use(createCsrfProtection(config))
  app.get('/resource', (_req, res) => {
    res.status(200).json({ ok: true })
  })
  app.post('/resource', (_req, res) => {
    res.status(201).json({ created: true })
  })
  app.options('/resource', (_req, res) => {
    res.status(204).end()
  })
  return app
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

/** The value of the readable CSRF cookie from a response. */
function csrfCookieValue(res: request.Response): string {
  return cookiePair(res, 'taskflow.csrf').slice('taskflow.csrf='.length)
}

/** Both cookies from a response, joined for a subsequent Cookie header. */
function allCookies(res: request.Response): string {
  return [cookiePair(res, 'taskflow.sid'), cookiePair(res, 'taskflow.csrf')].join('; ')
}

/** Calls to timingSafeEqual that carry two 64-character token buffers. */
function csrfComparisonCalls(): [Buffer, Buffer][] {
  const spy = vi.mocked(timingSafeEqual)
  return spy.mock.calls.filter(
    (args): args is [Buffer, Buffer] =>
      Buffer.isBuffer(args[0]) &&
      Buffer.isBuffer(args[1]) &&
      args[0].length === 64 &&
      args[1].length === 64,
  )
}

describe('CSRF protection', () => {
  beforeAll(async () => {
    await connectTestDatabase()
  })

  afterAll(async () => {
    await disconnectTestDatabase()
  })

  beforeEach(async () => {
    await clearCollection('sessions')
  })

  afterEach(async () => {
    await clearCollection('sessions')
  })

  it('issues a well-formed, readable CSRF cookie on safe requests', async () => {
    const res = await request(createProbeApp()).get('/resource')

    expect(res.status).toBe(200)
    const cookie = setCookieHeader(res).find((entry) => entry.startsWith('taskflow.csrf='))
    expect(cookie).toBeDefined()
    // Readable by frontend JavaScript — deliberately NOT HTTP-only...
    expect(cookie).not.toContain('HttpOnly')
    // ...but otherwise mirrors the session cookie's hardening.
    expect(cookie).toContain('SameSite=Lax')
    expect(cookie).toContain('Path=/')
    expect(cookie).not.toContain('Secure') // development configuration
    expect(csrfCookieValue(res)).toMatch(CSRF_TOKEN_PATTERN)
    // The HTTP-only session cookie is issued alongside it.
    expect(setCookieHeader(res).some((entry) => entry.startsWith('taskflow.sid='))).toBe(true)
  })

  it('marks the CSRF cookie Secure in production', async () => {
    const res = await request(createProbeApp('production')).get('/resource')

    expect(res.status).toBe(200)
    const cookie = setCookieHeader(res).find((entry) => entry.startsWith('taskflow.csrf='))
    expect(cookie).toContain('Secure')
  })

  it('binds the token to the server-side session (cookie mirrors session)', async () => {
    const res = await request(createProbeApp()).get('/resource')
    const token = csrfCookieValue(res)

    const db = mongoose.connection.db
    expect(db?.databaseName).toBe('taskflow_test')
    const docs = await db!.collection('sessions').find({}).toArray()

    expect(docs).toHaveLength(1)
    // connect-mongo stores the session as JSON by default (stringify: true).
    const stored: unknown = docs[0].session
    const sessionData: Record<string, unknown> =
      typeof stored === 'string' ? JSON.parse(stored) : stored
    expect(sessionData.csrfToken).toBe(token)
  })

  it('preserves the same token across requests in one session', async () => {
    const app = createProbeApp()

    const first = await request(app).get('/resource')
    const firstToken = csrfCookieValue(first)

    const second = await request(app).get('/resource').set('Cookie', allCookies(first))
    expect(second.status).toBe(200)
    expect(csrfCookieValue(second)).toBe(firstToken)
  })

  it('issues different tokens to different sessions', async () => {
    const app = createProbeApp()

    const first = await request(app).get('/resource') // no cookies → new session
    const second = await request(app).get('/resource') // no cookies → another session

    expect(csrfCookieValue(first)).toMatch(CSRF_TOKEN_PATTERN)
    expect(csrfCookieValue(second)).toMatch(CSRF_TOKEN_PATTERN)
    expect(csrfCookieValue(second)).not.toBe(csrfCookieValue(first))
  })

  it('allows safe methods without any token', async () => {
    const app = createProbeApp()

    const get = await request(app).get('/resource')
    const head = await request(app).head('/resource')
    const options = await request(app).options('/resource')

    expect(get.status).toBe(200)
    expect(head.status).toBe(200)
    expect(options.status).toBe(204)
  })

  it('rejects an unsafe request without a token', async () => {
    const res = await request(createProbeApp()).post('/resource')

    expect(res.status).toBe(403)
    expect(res.body).toEqual({ error: { message: 'CSRF token missing or invalid' } })
  })

  it('rejects an unsafe request with an invalid token', async () => {
    const app = createProbeApp()
    const established = await request(app).get('/resource') // session + token
    const wrongToken = 'f'.repeat(64) // well-formed, but not this session's token

    const res = await request(app)
      .post('/resource')
      .set('Cookie', allCookies(established))
      .set('X-CSRF-Token', wrongToken)

    expect(res.status).toBe(403)
    expect(res.body).toEqual({ error: { message: 'CSRF token missing or invalid' } })
  })

  it('accepts an unsafe request carrying the valid session-bound token', async () => {
    const app = createProbeApp()
    const established = await request(app).get('/resource')

    const res = await request(app)
      .post('/resource')
      .set('Cookie', allCookies(established))
      .set('X-CSRF-Token', csrfCookieValue(established))

    expect(res.status).toBe(201)
    expect(res.body).toEqual({ created: true })
  })

  it('rejects when cookie, header, and session disagree', async () => {
    const app = createProbeApp()
    const established = await request(app).get('/resource')
    const sessionToken = csrfCookieValue(established)

    // Real session cookie, but a tampered CSRF cookie and a header that
    // matches neither: only the session value is authoritative.
    const res = await request(app)
      .post('/resource')
      .set(
        'Cookie',
        [cookiePair(established, 'taskflow.sid'), `taskflow.csrf=${'a'.repeat(64)}`].join('; '),
      )
      .set('X-CSRF-Token', 'b'.repeat(64))

    expect(res.status).toBe(403)
    expect(sessionToken).toMatch(CSRF_TOKEN_PATTERN)
  })

  it('fails safely on malformed tokens (403, never a crash)', async () => {
    const app = createProbeApp()
    const established = await request(app).get('/resource')

    for (const malformed of ['not-a-token', 'abc', 'z'.repeat(64), '0'.repeat(63)]) {
      const res = await request(app)
        .post('/resource')
        .set('Cookie', allCookies(established))
        .set('X-CSRF-Token', malformed)
      expect(res.status).toBe(403)
    }
  })

  it('runs the timing-safe comparison only for well-formed tokens', async () => {
    const app = createProbeApp()
    const established = await request(app).get('/resource')
    const spy = vi.mocked(timingSafeEqual)
    spy.mockClear()

    // Well-formed, equal-length tokens reach the timing-safe comparison...
    const accepted = await request(app)
      .post('/resource')
      .set('Cookie', allCookies(established))
      .set('X-CSRF-Token', csrfCookieValue(established))
    expect(accepted.status).toBe(201)
    expect(csrfComparisonCalls().length).toBeGreaterThanOrEqual(1)

    // ...while a malformed header is rejected before any comparison runs.
    spy.mockClear()
    const rejected = await request(app)
      .post('/resource')
      .set('Cookie', allCookies(established))
      .set('X-CSRF-Token', 'not-a-token')
    expect(rejected.status).toBe(403)
    expect(csrfComparisonCalls()).toHaveLength(0)
  })
})

describe('CSRF and CORS in the full application pipeline', () => {
  beforeAll(async () => {
    await connectTestDatabase()
  })

  afterAll(async () => {
    await disconnectTestDatabase()
  })

  beforeEach(async () => {
    await clearCollection('sessions')
  })

  afterEach(async () => {
    await clearCollection('sessions')
  })

  it('handles an approved-origin preflight before session or CSRF run', async () => {
    const res = await request(createApp(buildConfig('development')))
      .options('/api/v1/health')
      .set('Origin', TEST_CLIENT_URL)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type, x-csrf-token')

    expect(res.status).toBe(204)
    expect(res.headers['access-control-allow-origin']).toBe(TEST_CLIENT_URL)
    expect(res.headers['access-control-allow-credentials']).toBe('true')
    // Short-circuited before the session middleware: no cookies were set.
    expect(setCookieHeader(res)).toHaveLength(0)
  })

  it('rejects an unsafe request through createApp even from the approved origin', async () => {
    // CORS constrains which site may READ responses; it never replaces
    // CSRF validation. An approved-origin POST without a token still fails.
    const res = await request(createApp(buildConfig('development')))
      .post('/api/v1/anything')
      .set('Origin', TEST_CLIENT_URL)

    expect(res.status).toBe(403)
    expect(res.headers['access-control-allow-origin']).toBe(TEST_CLIENT_URL)
    expect(res.body).toEqual({ error: { message: 'CSRF token missing or invalid' } })
  })

  it('lets a token-carrying unsafe request pass CSRF and reach the routes', async () => {
    const app = createApp(buildConfig('development'))

    const established = await request(app).get('/api/v1/health')
    const res = await request(app)
      .post('/api/v1/anything')
      .set('Cookie', allCookies(established))
      .set('X-CSRF-Token', csrfCookieValue(established))

    // CSRF passed (otherwise 403); no such route exists yet (M2.4).
    expect(res.status).toBe(404)
  })

  it('serves CORS headers on safe responses through createApp', async () => {
    const res = await request(createApp(buildConfig('development')))
      .get('/api/v1/health')
      .set('Origin', TEST_CLIENT_URL)

    expect(res.status).toBe(200)
    expect(res.headers['access-control-allow-origin']).toBe(TEST_CLIENT_URL)
    expect(res.headers['access-control-allow-credentials']).toBe('true')
    expect(res.headers['access-control-allow-origin']).not.toBe('*')
  })
})
