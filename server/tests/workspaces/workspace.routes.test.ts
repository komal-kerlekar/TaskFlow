import mongoose from 'mongoose'
import request from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../../src/app.js'
import type { AppConfig } from '../../src/config.js'
import { User } from '../../src/modules/users/user.model.js'
import { Workspace } from '../../src/modules/workspaces/workspace.model.js'
import {
  WorkspaceMembership,
  type WorkspaceRole,
} from '../../src/modules/workspaces/workspace-membership.model.js'
import {
  clearCollection,
  connectTestDatabase,
  disconnectTestDatabase,
  resolveTestDatabaseUri,
} from '../helpers/test-db.js'

/**
 * Workspace API tests (Milestone 5.1), exercised through the real
 * `createApp()` pipeline, so they verify the same middleware order
 * production runs (logger → security headers → CORS → JSON → session →
 * CSRF → routes).
 *
 * Fixture rules (same as auth.routes.test.ts):
 * - Session secret below is obviously fake and exists only in tests.
 * - A fresh app is built per test so each test starts with empty
 *   rate-limiter state (state is per-application-instance by design).
 * - Rate-limit cases deliberately send INVALID request bodies: the limiter
 *   runs before the handler, so attempts are still counted, but validation
 *   fails before anything is stored — keeping those tests cheap.
 * - Permission-matrix roles (admin/member) are seeded directly as
 *   memberships, because M5.1 has no membership-management endpoints yet
 *   (they arrive in M5.2); only the creator path exists through the API.
 */

const TEST_SESSION_SECRET = 'vitest-session-secret-fixture-not-a-real-secret-000000'
const TEST_CLIENT_URL = 'http://localhost:5173'

/** The one body every unauthenticated call must return. */
const GENERIC_UNAUTHENTICATED = { error: { message: 'Authentication required' } }
/** The one body every role-denied call must return. */
const GENERIC_FORBIDDEN = { error: { message: "You don't have permission to do that" } }
/** Non-member and unknown workspace are deliberately indistinguishable. */
const WORKSPACE_NOT_FOUND = { error: { message: 'Workspace not found' } }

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
 * replaced by the pairs found in the register response.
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

/** Register a fresh account (auto-login) and return its browser and id. */
async function register(
  app: ReturnType<typeof createApp>,
  email: string,
): Promise<{ browser: Browser; userId: string }> {
  const preSession = await establishSession(app)
  const res = await request(app)
    .post('/api/v1/auth/register')
    .set('Cookie', preSession.cookieHeader)
    .set('X-CSRF-Token', preSession.csrfToken)
    .send({ displayName: 'Test User', email, password: 'correct-horse-battery' })
  expect(res.status).toBe(201)
  return { browser: browserFrom(res), userId: res.body._id as string }
}

type App = ReturnType<typeof createApp>

function listWs(app: App, browser: Browser): request.Test {
  return request(app).get('/api/v1/workspaces').set('Cookie', browser.cookieHeader)
}

function getWs(app: App, browser: Browser, id: string): request.Test {
  return request(app).get(`/api/v1/workspaces/${id}`).set('Cookie', browser.cookieHeader)
}

function postWs(
  app: App,
  browser: Browser,
  body: unknown,
  csrfToken: string = browser.csrfToken,
): request.Test {
  return request(app)
    .post('/api/v1/workspaces')
    .set('Cookie', browser.cookieHeader)
    .set('X-CSRF-Token', csrfToken)
    .send(body as object)
}

function patchWs(
  app: App,
  browser: Browser,
  id: string,
  body: unknown,
  csrfToken: string = browser.csrfToken,
): request.Test {
  return request(app)
    .patch(`/api/v1/workspaces/${id}`)
    .set('Cookie', browser.cookieHeader)
    .set('X-CSRF-Token', csrfToken)
    .send(body as object)
}

function deleteWs(
  app: App,
  browser: Browser,
  id: string,
  csrfToken: string = browser.csrfToken,
): request.Test {
  return request(app)
    .delete(`/api/v1/workspaces/${id}`)
    .set('Cookie', browser.cookieHeader)
    .set('X-CSRF-Token', csrfToken)
}

/** Insert a membership directly (permission-matrix fixtures for M5.1). */
async function seedMembership(
  workspaceId: string,
  userId: string,
  role: WorkspaceRole,
): Promise<void> {
  await WorkspaceMembership.create({ workspaceId, userId, role })
}

async function clearWorkspaceData(): Promise<void> {
  await clearCollection(Workspace.collection.name)
  await clearCollection(WorkspaceMembership.collection.name)
  await clearCollection(User.collection.name)
  await clearCollection('sessions')
}

beforeAll(async () => {
  await connectTestDatabase()
  await clearWorkspaceData()
})

afterAll(async () => {
  // Leave no test data behind after the file finishes.
  await clearWorkspaceData()
  await disconnectTestDatabase()
})

beforeEach(async () => {
  await clearWorkspaceData()
})

describe('authentication and CSRF guards', () => {
  it('answers 401 to an anonymous caller on every route', async () => {
    const app = createApp(buildConfig())
    const anonymous = await establishSession(app)
    const workspaceId = new mongoose.Types.ObjectId().toString()

    const calls = [
      () => request(app).get('/api/v1/workspaces').set('Cookie', anonymous.cookieHeader),
      () =>
        request(app)
          .post('/api/v1/workspaces')
          .set('Cookie', anonymous.cookieHeader)
          .set('X-CSRF-Token', anonymous.csrfToken)
          .send({ name: 'Nope' }),
      () => request(app).get(`/api/v1/workspaces/${workspaceId}`).set('Cookie', anonymous.cookieHeader),
      () =>
        request(app)
          .patch(`/api/v1/workspaces/${workspaceId}`)
          .set('Cookie', anonymous.cookieHeader)
          .set('X-CSRF-Token', anonymous.csrfToken)
          .send({ name: 'Nope' }),
      () =>
        request(app)
          .delete(`/api/v1/workspaces/${workspaceId}`)
          .set('Cookie', anonymous.cookieHeader)
          .set('X-CSRF-Token', anonymous.csrfToken),
      // The session check runs before id parsing: anonymous + malformed id
      // is still 401, not 404 — authentication first, everything else after.
      () =>
        request(app)
          .get('/api/v1/workspaces/not-an-id')
          .set('Cookie', anonymous.cookieHeader),
    ]

    for (const call of calls) {
      const res = await call()
      expect(res.status).toBe(401)
      expect(res.body).toEqual(GENERIC_UNAUTHENTICATED)
    }
  })

  it('rejects unsafe requests without a CSRF token before any handler runs', async () => {
    const app = createApp(buildConfig())
    const { browser } = await register(app, 'ada@example.com')

    const responses = [
      await request(app)
        .post('/api/v1/workspaces')
        .set('Cookie', browser.cookieHeader)
        .send({ name: 'No CSRF' }),
      await request(app)
        .patch(`/api/v1/workspaces/${new mongoose.Types.ObjectId()}`)
        .set('Cookie', browser.cookieHeader)
        .send({ name: 'No CSRF' }),
      await request(app)
        .delete(`/api/v1/workspaces/${new mongoose.Types.ObjectId()}`)
        .set('Cookie', browser.cookieHeader),
    ]

    for (const res of responses) {
      expect(res.status).toBe(403)
      expect(res.body).toEqual({ error: { message: 'CSRF token missing or invalid' } })
    }
    // Nothing happened behind the rejected requests.
    expect(await Workspace.countDocuments()).toBe(0)
  })
})

describe('POST /api/v1/workspaces', () => {
  it('creates the workspace with an owner membership and returns it with role owner', async () => {
    const app = createApp(buildConfig())
    const { browser, userId } = await register(app, 'ada@example.com')

    const res = await postWs(app, browser, {
      name: '  Design Team  ',
      description: 'Product design',
    })

    expect(res.status).toBe(201)
    expect(res.body).toMatchObject({
      name: 'Design Team',
      description: 'Product design',
      role: 'owner',
    })
    expect(typeof res.body._id).toBe('string')
    expect(typeof res.body.createdAt).toBe('string')
    expect(typeof res.body.updatedAt).toBe('string')

    // The owner membership is created with the workspace, bound to the session user.
    const membership = await WorkspaceMembership.findOne({ workspaceId: res.body._id, userId })
    expect(membership?.role).toBe('owner')
  })

  it('rejects a name shorter than 2 characters with field details', async () => {
    const app = createApp(buildConfig())
    const { browser } = await register(app, 'ada@example.com')

    const res = await postWs(app, browser, { name: 'x' })

    expect(res.status).toBe(400)
    expect(res.body.error.message).toBe('Invalid request')
    expect(res.body.error.details[0].path).toBe('name')
    expect(await Workspace.countDocuments()).toBe(0)
  })

  it('rejects a description longer than 500 characters', async () => {
    const app = createApp(buildConfig())
    const { browser } = await register(app, 'ada@example.com')

    const res = await postWs(app, browser, {
      name: 'Design Team',
      description: 'd'.repeat(501),
    })

    expect(res.status).toBe(400)
    expect(res.body.error.details[0].path).toBe('description')
    expect(await Workspace.countDocuments()).toBe(0)
  })

  it('strips injected identity and role fields', async () => {
    const app = createApp(buildConfig())
    const { browser } = await register(app, 'ada@example.com')

    const res = await postWs(app, browser, {
      name: 'Design Team',
      ownerId: 'someone-else',
      role: 'admin',
      _id: 'injected',
    })

    expect(res.status).toBe(201)
    // The role is assigned by the server, never taken from the body.
    expect(res.body.role).toBe('owner')
    expect(res.body.ownerId).toBeUndefined()

    const stored = await Workspace.findById(res.body._id)
    expect(stored).not.toBeNull()
    expect(stored?.toObject()).not.toHaveProperty('ownerId')
  })

  it('answers 429 with Retry-After after 10 creations per hour', async () => {
    const app = createApp(buildConfig())
    const { browser } = await register(app, 'ada@example.com')

    // Invalid bodies still count: the limiter runs before the handler, and
    // validation fails before anything is stored.
    for (let attempt = 0; attempt < 10; attempt++) {
      const res = await postWs(app, browser, {})
      expect(res.status).toBe(400)
    }

    const rejected = await postWs(app, browser, {})
    expect(rejected.status).toBe(429)
    expect(rejected.headers['retry-after']).toBeDefined()
    expect(rejected.body).toEqual({
      error: { message: 'Too many requests. Please try again later.' },
    })
    expect(await Workspace.countDocuments()).toBe(0)
  })
})

describe('GET /api/v1/workspaces', () => {
  it('returns only the caller workspaces with their roles', async () => {
    const app = createApp(buildConfig())
    const alice = await register(app, 'alice@example.com')
    const bob = await register(app, 'bob@example.com')

    await postWs(app, alice.browser, { name: 'Alice One' })
    await postWs(app, alice.browser, { name: 'Alice Two' })
    await postWs(app, bob.browser, { name: 'Bob Only' })

    const res = await listWs(app, alice.browser)

    expect(res.status).toBe(200)
    expect(Array.isArray(res.body)).toBe(true)
    const names = res.body.map((workspace: { name: string }) => workspace.name).sort()
    expect(names).toEqual(['Alice One', 'Alice Two'])
    expect(
      res.body.every((workspace: { role: string }) => workspace.role === 'owner'),
    ).toBe(true)
  })

  it('returns an empty array for a user with no workspaces', async () => {
    const app = createApp(buildConfig())
    const { browser } = await register(app, 'ada@example.com')

    const res = await listWs(app, browser)

    expect(res.status).toBe(200)
    expect(res.body).toEqual([])
  })
})

describe('GET /api/v1/workspaces/:id', () => {
  it('returns the workspace with the caller role for a member', async () => {
    const app = createApp(buildConfig())
    const { browser } = await register(app, 'ada@example.com')
    const created = await postWs(app, browser, { name: 'Design Team', description: 'Notes' })

    const res = await getWs(app, browser, created.body._id)

    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({
      name: 'Design Team',
      description: 'Notes',
      role: 'owner',
    })
  })

  it('lets a seeded member view the workspace', async () => {
    const app = createApp(buildConfig())
    const owner = await register(app, 'owner@example.com')
    const member = await register(app, 'member@example.com')
    const created = await postWs(app, owner.browser, { name: 'Design Team' })
    await seedMembership(created.body._id, member.userId, 'member')

    const res = await getWs(app, member.browser, created.body._id)

    expect(res.status).toBe(200)
    expect(res.body.role).toBe('member')
  })

  it('answers an identical 404 for a non-member, an unknown id, and a malformed id', async () => {
    const app = createApp(buildConfig())
    const owner = await register(app, 'owner@example.com')
    const stranger = await register(app, 'stranger@example.com')
    const created = await postWs(app, owner.browser, { name: 'Design Team' })

    const nonMember = await getWs(app, stranger.browser, created.body._id)
    const unknown = await getWs(app, stranger.browser, new mongoose.Types.ObjectId().toString())
    const malformed = await getWs(app, stranger.browser, 'not-an-object-id')

    expect(nonMember.status).toBe(404)
    expect(unknown.status).toBe(404)
    expect(malformed.status).toBe(404)
    // Byte-identical bodies: a non-member must not learn the workspace exists.
    expect(unknown.body).toEqual(nonMember.body)
    expect(malformed.body).toEqual(nonMember.body)
    expect(nonMember.body).toEqual(WORKSPACE_NOT_FOUND)

    // The owner still sees it — the 404s are about access, not a broken route.
    const ownerView = await getWs(app, owner.browser, created.body._id)
    expect(ownerView.status).toBe(200)
  })
})

describe('PATCH /api/v1/workspaces/:id', () => {
  it('lets an owner rename and clear the description', async () => {
    const app = createApp(buildConfig())
    const { browser } = await register(app, 'ada@example.com')
    const created = await postWs(app, browser, {
      name: 'Old Name',
      description: 'Temporary',
    })

    const res = await patchWs(app, browser, created.body._id, {
      name: 'New Name',
      description: '',
    })

    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ name: 'New Name', description: '', role: 'owner' })
  })

  it('updates only the provided fields', async () => {
    const app = createApp(buildConfig())
    const { browser } = await register(app, 'ada@example.com')
    const created = await postWs(app, browser, { name: 'Old Name', description: 'Keep me' })

    const res = await patchWs(app, browser, created.body._id, { name: 'New Name' })

    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ name: 'New Name', description: 'Keep me' })
  })

  it('accepts an empty patch as a no-op', async () => {
    const app = createApp(buildConfig())
    const { browser } = await register(app, 'ada@example.com')
    const created = await postWs(app, browser, { name: 'Design Team', description: 'Notes' })

    const res = await patchWs(app, browser, created.body._id, {})

    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ name: 'Design Team', description: 'Notes' })
  })

  it('strips injected fields from an update', async () => {
    const app = createApp(buildConfig())
    const { browser, userId } = await register(app, 'ada@example.com')
    const created = await postWs(app, browser, { name: 'Design Team' })

    const res = await patchWs(app, browser, created.body._id, {
      name: 'New Name',
      role: 'member',
      ownerId: 'someone-else',
    })

    expect(res.status).toBe(200)
    expect(res.body.name).toBe('New Name')

    const stored = await Workspace.findById(created.body._id)
    expect(stored).not.toBeNull()
    expect(stored?.toObject()).not.toHaveProperty('ownerId')
    const membership = await WorkspaceMembership.findOne({
      workspaceId: created.body._id,
      userId,
    })
    expect(membership?.role).toBe('owner')
  })

  it('lets an admin update the workspace (permission matrix)', async () => {
    const app = createApp(buildConfig())
    const owner = await register(app, 'owner@example.com')
    const admin = await register(app, 'admin@example.com')
    const created = await postWs(app, owner.browser, { name: 'Design Team' })
    await seedMembership(created.body._id, admin.userId, 'admin')

    const res = await patchWs(app, admin.browser, created.body._id, { name: 'Renamed' })

    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ name: 'Renamed', role: 'admin' })
  })

  it('rejects a member with 403 and the fixed body', async () => {
    const app = createApp(buildConfig())
    const owner = await register(app, 'owner@example.com')
    const member = await register(app, 'member@example.com')
    const created = await postWs(app, owner.browser, { name: 'Design Team' })
    await seedMembership(created.body._id, member.userId, 'member')

    const res = await patchWs(app, member.browser, created.body._id, { name: 'Renamed' })

    expect(res.status).toBe(403)
    expect(res.body).toEqual(GENERIC_FORBIDDEN)
    // The rejected attempt changed nothing.
    const stored = await Workspace.findById(created.body._id)
    expect(stored?.name).toBe('Design Team')
  })

  it('answers 404 for a non-member', async () => {
    const app = createApp(buildConfig())
    const owner = await register(app, 'owner@example.com')
    const stranger = await register(app, 'stranger@example.com')
    const created = await postWs(app, owner.browser, { name: 'Design Team' })

    const res = await patchWs(app, stranger.browser, created.body._id, { name: 'Renamed' })

    expect(res.status).toBe(404)
    expect(res.body).toEqual(WORKSPACE_NOT_FOUND)
  })

  it('rejects invalid input with field details', async () => {
    const app = createApp(buildConfig())
    const { browser } = await register(app, 'ada@example.com')
    const created = await postWs(app, browser, { name: 'Design Team' })

    const res = await patchWs(app, browser, created.body._id, { name: 'x' })

    expect(res.status).toBe(400)
    expect(res.body.error.message).toBe('Invalid request')
    expect(res.body.error.details[0].path).toBe('name')
  })
})

describe('DELETE /api/v1/workspaces/:id', () => {
  it('lets an owner delete the workspace and cascades to memberships', async () => {
    const app = createApp(buildConfig())
    const owner = await register(app, 'owner@example.com')
    const member = await register(app, 'member@example.com')
    const created = await postWs(app, owner.browser, { name: 'Doomed' })
    await seedMembership(created.body._id, member.userId, 'member')

    const res = await deleteWs(app, owner.browser, created.body._id)

    expect(res.status).toBe(204)
    expect(await Workspace.findById(created.body._id)).toBeNull()
    expect(await WorkspaceMembership.countDocuments({ workspaceId: created.body._id })).toBe(0)
    // The former member's list is empty again.
    const memberList = await listWs(app, member.browser)
    expect(memberList.body).toEqual([])
  })

  it('rejects an admin (delete is owner-only)', async () => {
    const app = createApp(buildConfig())
    const owner = await register(app, 'owner@example.com')
    const admin = await register(app, 'admin@example.com')
    const created = await postWs(app, owner.browser, { name: 'Design Team' })
    await seedMembership(created.body._id, admin.userId, 'admin')

    const res = await deleteWs(app, admin.browser, created.body._id)

    expect(res.status).toBe(403)
    expect(res.body).toEqual(GENERIC_FORBIDDEN)
    expect(await Workspace.findById(created.body._id)).not.toBeNull()
  })

  it('rejects a member', async () => {
    const app = createApp(buildConfig())
    const owner = await register(app, 'owner@example.com')
    const member = await register(app, 'member@example.com')
    const created = await postWs(app, owner.browser, { name: 'Design Team' })
    await seedMembership(created.body._id, member.userId, 'member')

    const res = await deleteWs(app, member.browser, created.body._id)

    expect(res.status).toBe(403)
    expect(res.body).toEqual(GENERIC_FORBIDDEN)
    expect(await Workspace.findById(created.body._id)).not.toBeNull()
  })

  it('answers 404 for a non-member', async () => {
    const app = createApp(buildConfig())
    const owner = await register(app, 'owner@example.com')
    const stranger = await register(app, 'stranger@example.com')
    const created = await postWs(app, owner.browser, { name: 'Design Team' })

    const res = await deleteWs(app, stranger.browser, created.body._id)

    expect(res.status).toBe(404)
    expect(res.body).toEqual(WORKSPACE_NOT_FOUND)
    expect(await Workspace.findById(created.body._id)).not.toBeNull()
  })

  it('answers 404 on a second delete', async () => {
    const app = createApp(buildConfig())
    const { browser } = await register(app, 'ada@example.com')
    const created = await postWs(app, browser, { name: 'Design Team' })

    const first = await deleteWs(app, browser, created.body._id)
    const second = await deleteWs(app, browser, created.body._id)

    expect(first.status).toBe(204)
    // The owner membership went with the workspace, so the caller is now a
    // non-member — indistinguishable from an unknown workspace.
    expect(second.status).toBe(404)
    expect(second.body).toEqual(WORKSPACE_NOT_FOUND)
  })
})
