import express from 'express'
import request from 'supertest'
import { describe, expect, it } from 'vitest'
import { createRateLimiter } from '../../src/middleware/rate-limit.js'

/**
 * Rate-limiter tests (Milestone 2.4).
 *
 * Deliberately independent of the database and of authentication: the
 * limiter runs in front of a tiny probe app with a dummy route, so nothing
 * here touches taskflow_test and no Argon2 work is performed. The limits
 * themselves are injected through the factory — production wires fixed
 * constants in the auth router, and each createApp builds its own limiter
 * instance (see the instance-isolation test below).
 */
function createProbeApp(options: {
  windowMs: number
  max: number
}): express.Express {
  const app = express()
  app.use(createRateLimiter(options))
  app.post('/limited', (_req, res) => {
    res.status(200).json({ ok: true })
  })
  return app
}

describe('rate limiter', () => {
  it('allows up to the maximum, then answers 429 with the standard envelope', async () => {
    const app = createProbeApp({ windowMs: 60_000, max: 3 })

    for (let attempt = 0; attempt < 3; attempt++) {
      const allowed = await request(app).post('/limited')
      expect(allowed.status).toBe(200)
    }

    const blocked = await request(app).post('/limited')
    expect(blocked.status).toBe(429)
    expect(blocked.body).toEqual({
      error: { message: 'Too many requests. Please try again later.' },
    })
  })

  it('sets a Retry-After header counting whole seconds left in the window', async () => {
    const app = createProbeApp({ windowMs: 60_000, max: 1 })

    await request(app).post('/limited')
    const blocked = await request(app).post('/limited')

    expect(blocked.status).toBe(429)
    const retryAfter = Number(blocked.headers['retry-after'])
    expect(Number.isInteger(retryAfter)).toBe(true)
    expect(retryAfter).toBeGreaterThanOrEqual(1)
    expect(retryAfter).toBeLessThanOrEqual(60)
  })

  it('resets the counter once the window has expired', async () => {
    const app = createProbeApp({ windowMs: 150, max: 2 })

    expect((await request(app).post('/limited')).status).toBe(200)
    expect((await request(app).post('/limited')).status).toBe(200)
    expect((await request(app).post('/limited')).status).toBe(429)

    await new Promise((resolve) => setTimeout(resolve, 200))

    expect((await request(app).post('/limited')).status).toBe(200)
  })

  it('tracks each client IP in its own budget', async () => {
    // trust proxy is enabled only in this probe so X-Forwarded-For selects
    // the key; production keys on req.ip without trust proxy (documented).
    const app = createProbeApp({ windowMs: 60_000, max: 1 })
    app.set('trust proxy', true)

    const first = await request(app).post('/limited').set('X-Forwarded-For', '203.0.113.7')
    const repeated = await request(app).post('/limited').set('X-Forwarded-For', '203.0.113.7')
    const otherClient = await request(app).post('/limited').set('X-Forwarded-For', '198.51.100.9')

    expect(first.status).toBe(200)
    expect(repeated.status).toBe(429)
    expect(otherClient.status).toBe(200)
  })

  it('keeps state per limiter instance — no shared module-level counters', async () => {
    const firstApp = createProbeApp({ windowMs: 60_000, max: 1 })
    const secondApp = createProbeApp({ windowMs: 60_000, max: 1 })

    expect((await request(firstApp).post('/limited')).status).toBe(200)
    expect((await request(firstApp).post('/limited')).status).toBe(429)
    // A separate instance starts with its own empty budget: one application's
    // counters can never reset or weaken another's.
    expect((await request(secondApp).post('/limited')).status).toBe(200)
  })
})
