import express from 'express'
import request from 'supertest'
import { describe, expect, it } from 'vitest'
import type { AppConfig } from '../../src/config.js'
import { createCorsMiddleware } from '../../src/middleware/cors.js'

/**
 * CORS configuration tests (Milestone 2, CSRF and CORS).
 *
 * Policy: exactly one approved origin (CLIENT_URL), credentialed requests
 * allowed only for that origin, explicit methods and headers, preflight
 * answered with 204. No wildcard is ever emitted and unapproved origins
 * receive no CORS headers at all (they are not reflected).
 *
 * These tests use a bare app — the CORS middleware needs no session or
 * database.
 */
const TEST_CLIENT_URL = 'http://localhost:5173'

function buildConfig(clientUrl: string): AppConfig {
  return {
    port: 0,
    nodeEnv: 'development',
    mongodbUri: 'mongodb://127.0.0.1:27017/taskflow_test',
    sessionSecret: 'vitest-session-secret-fixture-not-a-real-secret-000000',
    clientUrl,
  }
}

function createProbeApp(clientUrl: string = TEST_CLIENT_URL): express.Express {
  const app = express()
  app.use(createCorsMiddleware(buildConfig(clientUrl)))
  app.get('/resource', (_req, res) => {
    res.status(200).json({ ok: true })
  })
  app.post('/resource', (_req, res) => {
    res.status(201).json({ created: true })
  })
  return app
}

describe('CORS configuration', () => {
  it('grants credentialed access to the approved origin', async () => {
    const res = await request(createProbeApp()).get('/resource').set('Origin', TEST_CLIENT_URL)

    expect(res.status).toBe(200)
    expect(res.headers['access-control-allow-origin']).toBe(TEST_CLIENT_URL)
    expect(res.headers['access-control-allow-credentials']).toBe('true')
    expect(res.headers['vary']).toContain('Origin')
  })

  it('does not grant credentialed access to an unapproved origin', async () => {
    const res = await request(createProbeApp())
      .get('/resource')
      .set('Origin', 'https://evil.example')

    expect(res.status).toBe(200) // the request itself is served...
    expect(res.headers['access-control-allow-origin']).toBeUndefined() // ...but no CORS grant
    expect(res.headers['access-control-allow-credentials']).toBeUndefined()
  })

  it('never emits a wildcard origin', async () => {
    const app = createProbeApp()

    const approved = await request(app).get('/resource').set('Origin', TEST_CLIENT_URL)
    const unapproved = await request(app).get('/resource').set('Origin', 'https://evil.example')
    const preflight = await request(app)
      .options('/resource')
      .set('Origin', TEST_CLIENT_URL)
      .set('Access-Control-Request-Method', 'POST')

    for (const res of [approved, unapproved, preflight]) {
      expect(res.headers['access-control-allow-origin']).not.toBe('*')
      expect(res.headers['access-control-allow-origin']).not.toBe('* ')
    }
  })

  it('answers an approved-origin preflight with the allowed methods and headers', async () => {
    const res = await request(createProbeApp())
      .options('/resource')
      .set('Origin', TEST_CLIENT_URL)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type, x-csrf-token')

    expect(res.status).toBe(204)
    expect(res.text).toBe('')
    expect(res.headers['access-control-allow-origin']).toBe(TEST_CLIENT_URL)
    expect(res.headers['access-control-allow-credentials']).toBe('true')

    const methods = (res.headers['access-control-allow-methods'] ?? '').toLowerCase()
    for (const method of ['get', 'head', 'post', 'put', 'patch', 'delete']) {
      expect(methods).toContain(method)
    }

    const headers = (res.headers['access-control-allow-headers'] ?? '').toLowerCase()
    expect(headers).toContain('content-type')
    expect(headers).toContain('x-csrf-token')
    // M4.4: the Google link start's XHR marker is a frontend request header.
    expect(headers).toContain('x-requested-with')
  })

  it('answers an unapproved-origin preflight without CORS grants', async () => {
    const res = await request(createProbeApp())
      .options('/resource')
      .set('Origin', 'https://evil.example')
      .set('Access-Control-Request-Method', 'POST')

    expect(res.status).toBe(204)
    expect(res.headers['access-control-allow-origin']).toBeUndefined()
    expect(res.headers['access-control-allow-credentials']).toBeUndefined()
  })

  it('does not emit CORS headers when no Origin header is present', async () => {
    const res = await request(createProbeApp()).get('/resource')

    expect(res.status).toBe(200)
    expect(res.headers['access-control-allow-origin']).toBeUndefined()
    expect(res.headers['access-control-allow-credentials']).toBeUndefined()
  })

  it('serves actual requests (not just preflights) for the approved origin', async () => {
    const res = await request(createProbeApp())
      .post('/resource')
      .set('Origin', TEST_CLIENT_URL)
      .set('Content-Type', 'application/json')
      .send('{}')

    expect(res.status).toBe(201)
    expect(res.headers['access-control-allow-origin']).toBe(TEST_CLIENT_URL)
    expect(res.headers['access-control-allow-credentials']).toBe('true')
  })
})
