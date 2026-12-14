import express from 'express'
import mongoose from 'mongoose'
import request from 'supertest'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../../src/app.js'
import type { AppConfig } from '../../src/config.js'
import { createSessionMiddleware } from '../../src/middleware/session.js'
import {
  clearCollection,
  connectTestDatabase,
  disconnectTestDatabase,
  resolveTestDatabaseUri,
} from '../helpers/test-db.js'

/**
 * Session infrastructure tests (Milestone 2, Session Infrastructure).
 *
 * All session documents are written to taskflow_test through the shared
 * mongoose connection — the store reuses that connection, so these tests
 * also prove the store never opens a connection of its own.
 *
 * The fixture secret below is obviously fake and exists only in tests; it
 * is not a real credential.
 */
const TEST_SESSION_SECRET = 'vitest-session-secret-fixture-not-a-real-secret-000000'

function buildConfig(nodeEnv: 'development' | 'production'): AppConfig {
  return {
    port: 0,
    nodeEnv,
    mongodbUri: resolveTestDatabaseUri(),
    sessionSecret: TEST_SESSION_SECRET,
    clientUrl: 'http://localhost:5173',
  }
}

/**
 * A minimal app with the session middleware and two probe routes. The real
 * app's auth endpoints (implemented in M2.4) are covered in
 * tests/auth/auth.routes.test.ts; here, session behavior is verified
 * against the same exported factory createApp uses.
 */
function createProbeApp(nodeEnv: 'development' | 'production' = 'development'): express.Express {
  const app = express()
  app.use(createSessionMiddleware(buildConfig(nodeEnv)))
  app.post('/probe', (req, res) => {
    req.session.userId = 'user-abc123'
    res.status(204).end()
  })
  app.get('/probe', (req, res) => {
    res.status(200).json({ userId: req.session.userId ?? null })
  })
  app.get('/untouched', (_req, res) => {
    res.status(200).end()
  })
  app.get('/cookie-info', (req, res) => {
    // Read-only: reports the effective cookie configuration without
    // modifying (and therefore without saving) the session.
    res.status(200).json({ secure: req.session.cookie.secure })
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

function sessionCookie(res: request.Response): string {
  const entry = setCookieHeader(res).find((cookie) => cookie.startsWith('taskflow.sid='))
  if (!entry) {
    throw new Error('Expected a taskflow.sid session cookie in the response')
  }
  return entry.split(';')[0]
}

describe('session middleware', () => {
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

  it('sets a hardened session cookie when a session is first written', async () => {
    const res = await request(createProbeApp()).post('/probe')

    expect(res.status).toBe(204)
    const cookies = setCookieHeader(res)
    expect(cookies).toHaveLength(1)
    const cookie = cookies[0]
    expect(cookie).toContain('taskflow.sid=')
    expect(cookie).toContain('HttpOnly')
    expect(cookie).toContain('SameSite=Lax')
    expect(cookie).toContain('Path=/')
    expect(cookie).not.toContain('Secure')

    // The 7-day lifetime is expressed as an Expires date ~7 days out.
    const expiresMatch = cookie.match(/Expires=(.+?)(?:;|$)/)
    expect(expiresMatch).not.toBeNull()
    const expiresAt = Date.parse(expiresMatch![1])
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000
    expect(expiresAt).toBeGreaterThan(Date.now() + sevenDaysMs - 60_000)
    expect(expiresAt).toBeLessThanOrEqual(Date.now() + sevenDaysMs + 60_000)
  })

  it('marks the session cookie Secure in production', async () => {
    // The Secure flag is not visible on the wire here: express-session
    // correctly withholds secure cookies from plain-HTTP connections.
    // The effective configuration is what this milestone controls.
    const res = await request(createProbeApp('production')).get('/cookie-info')

    expect(res.status).toBe(200)
    expect(res.body).toEqual({ secure: true })
  })

  it('does not create a session for requests that never modify it', async () => {
    const res = await request(createProbeApp()).get('/untouched')

    expect(res.status).toBe(200)
    expect(setCookieHeader(res)).toHaveLength(0)
  })

  it('persists the session across requests', async () => {
    const app = createProbeApp()

    const first = await request(app).post('/probe')
    expect(first.status).toBe(204)

    const second = await request(app).get('/probe').set('Cookie', sessionCookie(first))
    expect(second.status).toBe(200)
    expect(second.body).toEqual({ userId: 'user-abc123' })
  })

  it('stores sessions in the connected test database', async () => {
    await request(createProbeApp()).post('/probe')

    const db = mongoose.connection.db
    expect(db?.databaseName).toBe('taskflow_test')
    const docs = await db!.collection('sessions').find({}).toArray()

    expect(docs).toHaveLength(1)
    expect(JSON.stringify(docs[0].session)).toContain('user-abc123')
    expect(docs[0].expires).toBeInstanceOf(Date)
    expect((docs[0].expires as Date).getTime()).toBeGreaterThan(Date.now())
  })

  it('keeps the health endpoint working through createApp', async () => {
    const res = await request(createApp(buildConfig('development'))).get('/api/v1/health')

    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ status: 'ok', database: { status: 'connected' } })
    // Since the CSRF milestone the CSRF middleware issues a session-bound
    // token on every safe request, so the response now carries both the
    // HTTP-only session cookie and the readable CSRF cookie.
    const cookies = setCookieHeader(res)
    expect(cookies.some((cookie) => cookie.startsWith('taskflow.sid='))).toBe(true)
    expect(cookies.some((cookie) => cookie.startsWith('taskflow.csrf='))).toBe(true)
  })
})
