import { Types } from 'mongoose'
import { z } from 'zod'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearCollection,
  connectTestDatabase,
  disconnectTestDatabase,
} from '../helpers/test-db.js'
import { User } from '../../src/modules/users/user.model.js'
import { Workspace } from '../../src/modules/workspaces/workspace.model.js'
import { WorkspaceMembership } from '../../src/modules/workspaces/workspace-membership.model.js'
import {
  createWorkspace,
  deleteWorkspace,
  findMembershipRole,
  getWorkspace,
  listWorkspacesForUser,
  updateWorkspace,
} from '../../src/modules/workspaces/workspace.service.js'

/**
 * Workspace service tests (Milestone 5.1): create-with-owner (including the
 * rollback path), list, get, partial update, delete cascade, and the role
 * lookup used by the authorization middleware.
 *
 * Users are seeded directly as password-free fixtures because these tests
 * exercise the service, not the auth API. Every collection the file touches
 * is cleared before and after each test (files run sequentially).
 */

const FAKE_HASH = '$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHQ$YWJjZGVmZ2hpamtsbW5vcA'

async function seedUser(email: string): Promise<string> {
  const user = await User.create({
    displayName: 'Test User',
    email,
    passwordHash: FAKE_HASH,
    provider: 'local',
  })
  return user._id.toString()
}

beforeAll(async () => {
  await connectTestDatabase()
  await clearCollection(Workspace.collection.name)
  await clearCollection(WorkspaceMembership.collection.name)
  await clearCollection(User.collection.name)
})

afterAll(async () => {
  // Leave no test data behind after the file finishes.
  await clearCollection(Workspace.collection.name)
  await clearCollection(WorkspaceMembership.collection.name)
  await clearCollection(User.collection.name)
  await disconnectTestDatabase()
})

beforeEach(async () => {
  await clearCollection(Workspace.collection.name)
  await clearCollection(WorkspaceMembership.collection.name)
  await clearCollection(User.collection.name)
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('createWorkspace', () => {
  it('creates the workspace with the creator as owner and returns a summary', async () => {
    const userId = await seedUser('ada@example.com')

    const summary = await createWorkspace(userId, {
      name: '  Design Team  ',
      description: 'Product design',
    })

    expect(summary).toMatchObject({
      name: 'Design Team',
      description: 'Product design',
      role: 'owner',
    })
    expect(typeof summary._id).toBe('string')
    expect(summary.createdAt).toBeInstanceOf(Date)
    expect(summary.updatedAt).toBeInstanceOf(Date)

    // The owner membership is part of the creation, not a separate step.
    const membership = await WorkspaceMembership.findOne({ workspaceId: summary._id, userId })
    expect(membership?.role).toBe('owner')
  })

  it('omits the description from the summary and storage when none was given', async () => {
    const userId = await seedUser('ada@example.com')

    const summary = await createWorkspace(userId, { name: 'Design Team' })

    expect(summary.description).toBeUndefined()
    const stored = await Workspace.findById(summary._id)
    expect(stored).not.toBeNull()
    expect(stored?.description).toBeUndefined()
  })

  it('allows different workspaces to share the same name', async () => {
    const userId = await seedUser('ada@example.com')

    const first = await createWorkspace(userId, { name: 'Design Team' })
    const second = await createWorkspace(userId, { name: 'Design Team' })

    expect(first._id).not.toBe(second._id)
    expect(await Workspace.countDocuments()).toBe(2)
  })

  it('rejects invalid input with a ZodError and stores nothing', async () => {
    const userId = await seedUser('ada@example.com')

    await expect(createWorkspace(userId, { name: 'x' })).rejects.toBeInstanceOf(z.ZodError)
    expect(await Workspace.countDocuments()).toBe(0)
    expect(await WorkspaceMembership.countDocuments()).toBe(0)
  })

  it('strips injected identity and role fields', async () => {
    const userId = await seedUser('ada@example.com')

    const summary = await createWorkspace(userId, {
      name: 'Design Team',
      ownerId: 'someone-else',
      role: 'admin',
      _id: 'injected',
    })

    // The role comes from the server, never from the request body.
    expect(summary.role).toBe('owner')
    const stored = await Workspace.findById(summary._id)
    expect(stored).not.toBeNull()
    expect(stored?.toObject()).not.toHaveProperty('ownerId')
  })

  it('rolls back the workspace when the owner membership cannot be created', async () => {
    const userId = await seedUser('ada@example.com')
    vi.spyOn(WorkspaceMembership, 'create').mockRejectedValueOnce(
      new Error('membership insert failed'),
    )

    await expect(createWorkspace(userId, { name: 'Design Team' })).rejects.toThrow(
      'membership insert failed',
    )

    // A workspace without its owner membership would be unreachable.
    expect(await Workspace.countDocuments()).toBe(0)
    expect(await WorkspaceMembership.countDocuments()).toBe(0)
  })
})

describe('listWorkspacesForUser', () => {
  it('returns only the caller workspaces with their roles', async () => {
    const alice = await seedUser('alice@example.com')
    const bob = await seedUser('bob@example.com')
    await createWorkspace(alice, { name: 'Alice One' })
    await createWorkspace(alice, { name: 'Alice Two' })
    await createWorkspace(bob, { name: 'Bob Only' })

    const list = await listWorkspacesForUser(alice)

    expect(list.map((workspace) => workspace.name).sort()).toEqual(['Alice One', 'Alice Two'])
    expect(list.every((workspace) => workspace.role === 'owner')).toBe(true)
  })

  it('returns an empty array for a user with no workspaces', async () => {
    const ada = await seedUser('ada@example.com')

    expect(await listWorkspacesForUser(ada)).toEqual([])
  })

  it('returns workspaces in creation order (oldest first)', async () => {
    const ada = await seedUser('ada@example.com')
    await createWorkspace(ada, { name: 'First' })
    // Distinct millisecond timestamps make the order deterministic even
    // when both inserts would otherwise land in the same millisecond.
    await new Promise((resolve) => setTimeout(resolve, 10))
    await createWorkspace(ada, { name: 'Second' })

    const list = await listWorkspacesForUser(ada)

    expect(list.map((workspace) => workspace.name)).toEqual(['First', 'Second'])
  })
})

describe('getWorkspace', () => {
  it('returns the stored workspace for a valid id', async () => {
    const ada = await seedUser('ada@example.com')
    const created = await createWorkspace(ada, { name: 'Design Team' })

    const found = await getWorkspace(created._id)

    expect(found?.name).toBe('Design Team')
  })

  it('returns null for a malformed id (never a CastError)', async () => {
    expect(await getWorkspace('not-an-object-id')).toBeNull()
  })

  it('returns null for an unknown id', async () => {
    expect(await getWorkspace(new Types.ObjectId().toString())).toBeNull()
  })
})

describe('updateWorkspace', () => {
  it('applies a partial update and keeps the other fields', async () => {
    const ada = await seedUser('ada@example.com')
    const created = await createWorkspace(ada, { name: 'Old Name', description: 'Keep me' })

    const updated = await updateWorkspace(created._id, { name: 'New Name' })

    expect(updated).not.toBeNull()
    expect(updated?.name).toBe('New Name')
    expect(updated?.description).toBe('Keep me')
  })

  it('can clear the description with an empty string', async () => {
    const ada = await seedUser('ada@example.com')
    const created = await createWorkspace(ada, { name: 'Design Team', description: 'Temporary' })

    const updated = await updateWorkspace(created._id, { description: '' })

    expect(updated?.description).toBe('')
  })

  it('treats an empty patch as a no-op and returns the current workspace', async () => {
    const ada = await seedUser('ada@example.com')
    const created = await createWorkspace(ada, { name: 'Design Team', description: 'Notes' })

    const updated = await updateWorkspace(created._id, {})

    expect(updated).not.toBeNull()
    expect(updated?.name).toBe('Design Team')
    expect(updated?.description).toBe('Notes')
  })

  it('strips unknown fields instead of applying them', async () => {
    const ada = await seedUser('ada@example.com')
    const created = await createWorkspace(ada, { name: 'Design Team' })

    const updated = await updateWorkspace(created._id, {
      name: 'New Name',
      role: 'member',
      ownerId: 'someone-else',
    })

    expect(updated?.name).toBe('New Name')
    const stored = await Workspace.findById(created._id)
    expect(stored).not.toBeNull()
    expect(stored?.toObject()).not.toHaveProperty('ownerId')
    // The membership role is untouched by body input.
    const membership = await WorkspaceMembership.findOne({ workspaceId: created._id, userId: ada })
    expect(membership?.role).toBe('owner')
  })

  it('rejects invalid input with a ZodError and stores nothing', async () => {
    const ada = await seedUser('ada@example.com')
    const created = await createWorkspace(ada, { name: 'Design Team' })

    await expect(updateWorkspace(created._id, { name: 'x' })).rejects.toBeInstanceOf(z.ZodError)
    const stored = await Workspace.findById(created._id)
    expect(stored?.name).toBe('Design Team')
  })

  it('returns null for an unknown id', async () => {
    expect(await updateWorkspace(new Types.ObjectId().toString(), { name: 'New Name' })).toBeNull()
  })

  it('returns null for a malformed id (never a CastError)', async () => {
    expect(await updateWorkspace('not-an-object-id', { name: 'New Name' })).toBeNull()
  })
})

describe('deleteWorkspace', () => {
  it('removes the workspace and all of its memberships', async () => {
    const ada = await seedUser('ada@example.com')
    const bob = await seedUser('bob@example.com')
    const doomed = await createWorkspace(ada, { name: 'Doomed' })
    const survivor = await createWorkspace(ada, { name: 'Survivor' })
    await WorkspaceMembership.create({ workspaceId: doomed._id, userId: bob, role: 'member' })

    await deleteWorkspace(doomed._id)

    expect(await Workspace.findById(doomed._id)).toBeNull()
    expect(await WorkspaceMembership.countDocuments({ workspaceId: doomed._id })).toBe(0)
    // Unrelated data is untouched.
    expect(await Workspace.findById(survivor._id)).not.toBeNull()
    expect(await WorkspaceMembership.countDocuments({ workspaceId: survivor._id })).toBe(1)
  })

  it('ignores a malformed id without throwing', async () => {
    await expect(deleteWorkspace('not-an-object-id')).resolves.toBeUndefined()
  })
})

describe('findMembershipRole', () => {
  it('returns the owner role of the creator', async () => {
    const ada = await seedUser('ada@example.com')
    const created = await createWorkspace(ada, { name: 'Design Team' })

    expect(await findMembershipRole(created._id, ada)).toBe('owner')
  })

  it('returns a seeded admin role', async () => {
    const ada = await seedUser('ada@example.com')
    const bob = await seedUser('bob@example.com')
    const created = await createWorkspace(ada, { name: 'Design Team' })
    await WorkspaceMembership.create({ workspaceId: created._id, userId: bob, role: 'admin' })

    expect(await findMembershipRole(created._id, bob)).toBe('admin')
  })

  it('returns null for a user who is not a member', async () => {
    const ada = await seedUser('ada@example.com')
    const bob = await seedUser('bob@example.com')
    const created = await createWorkspace(ada, { name: 'Design Team' })

    expect(await findMembershipRole(created._id, bob)).toBeNull()
  })

  it('returns null for malformed ids', async () => {
    expect(await findMembershipRole('not-an-object-id', 'also-not-an-id')).toBeNull()
  })
})
