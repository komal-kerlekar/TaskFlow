import { Types } from 'mongoose'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import {
  clearCollection,
  connectTestDatabase,
  disconnectTestDatabase,
} from '../helpers/test-db.js'
import { Workspace } from '../../src/modules/workspaces/workspace.model.js'
import { WorkspaceMembership } from '../../src/modules/workspaces/workspace-membership.model.js'

/**
 * Workspace data model tests (Milestone 5.1).
 *
 * Collection names are read from the models themselves (`Model.collection.name`)
 * so the cleanup helper can never drift from Mongoose's pluralization.
 * The test database is shared and files run sequentially; these tests clear
 * every collection they use before and after they run.
 */

const workspace = { name: 'Design Team' }

// Collections are cleared before each test, so fixed ids are safe.
const workspaceId = new Types.ObjectId()
const userId = new Types.ObjectId()
const ownerMembership = { workspaceId, userId, role: 'owner' as const }

beforeAll(async () => {
  await connectTestDatabase()
  await clearCollection(Workspace.collection.name)
  await clearCollection(WorkspaceMembership.collection.name)
  // Wait for the indexes (unique compound + userId) before testing them.
  await Workspace.init()
  await WorkspaceMembership.init()
})

afterAll(async () => {
  // Leave no test data behind after the file finishes.
  await clearCollection(Workspace.collection.name)
  await clearCollection(WorkspaceMembership.collection.name)
  await disconnectTestDatabase()
})

beforeEach(async () => {
  await clearCollection(Workspace.collection.name)
  await clearCollection(WorkspaceMembership.collection.name)
})

describe('Workspace model', () => {
  it('saves a valid workspace with timestamps', async () => {
    const saved = await Workspace.create(workspace)

    expect(saved.name).toBe('Design Team')
    expect(saved.createdAt).toBeInstanceOf(Date)
    expect(saved.updatedAt).toBeInstanceOf(Date)
  })

  it('trims the name on save (storage backstop)', async () => {
    const saved = await Workspace.create({ name: '  Design Team  ' })

    expect(saved.name).toBe('Design Team')
  })

  it('omits the description when it is not provided', async () => {
    const saved = await Workspace.create(workspace)

    expect(saved.description).toBeUndefined()
    expect('description' in saved.toObject()).toBe(false)
  })

  it('accepts an optional description', async () => {
    const saved = await Workspace.create({ ...workspace, description: 'Product design' })

    expect(saved.description).toBe('Product design')
  })

  it('rejects a name shorter than 2 characters (schema backstop)', async () => {
    // Bypasses the service/Zod layer on purpose: the schema must hold the
    // limit even for direct model operations.
    const invalid = new Workspace({ name: 'A' })

    await expect(invalid.validate()).rejects.toThrow(/name/)
  })

  it('rejects a name longer than 100 characters (schema backstop)', async () => {
    const invalid = new Workspace({ name: 'a'.repeat(101) })

    await expect(invalid.validate()).rejects.toThrow(/name/)
  })

  it('rejects a description longer than 500 characters (schema backstop)', async () => {
    const invalid = new Workspace({ name: 'Valid name', description: 'd'.repeat(501) })

    await expect(invalid.validate()).rejects.toThrow(/description/)
  })
})

describe('WorkspaceMembership model', () => {
  it('saves a membership with a role and timestamps', async () => {
    const saved = await WorkspaceMembership.create(ownerMembership)

    expect(saved.role).toBe('owner')
    expect(saved.workspaceId.toString()).toBe(workspaceId.toString())
    expect(saved.userId.toString()).toBe(userId.toString())
    expect(saved.createdAt).toBeInstanceOf(Date)
    expect(saved.updatedAt).toBeInstanceOf(Date)
  })

  it('rejects a duplicate membership for the same user and workspace (unique index)', async () => {
    await WorkspaceMembership.create(ownerMembership)

    await expect(WorkspaceMembership.create(ownerMembership)).rejects.toMatchObject({ code: 11000 })
  })

  it('allows different users to be members of the same workspace', async () => {
    await WorkspaceMembership.create(ownerMembership)
    await WorkspaceMembership.create({ ...ownerMembership, userId: new Types.ObjectId() })

    expect(await WorkspaceMembership.countDocuments()).toBe(2)
  })

  it('rejects an unknown role (enum backstop)', async () => {
    const invalid = new WorkspaceMembership({ ...ownerMembership, role: 'superuser' })

    await expect(invalid.validate()).rejects.toThrow(/role/)
  })

  it('requires a workspace and a user', async () => {
    const invalid = new WorkspaceMembership({ role: 'member' })

    await expect(invalid.validate()).rejects.toThrow(/workspaceId/)
    await expect(invalid.validate()).rejects.toThrow(/userId/)
  })

  it('defines the indexes the access patterns need', async () => {
    // Mongoose's collection.getIndexes() returns `{ <index name>: [[field, direction], ...] }`.
    const indexes = (await WorkspaceMembership.collection.getIndexes()) as Record<
      string,
      Array<[string, number]>
    >
    const allIndexes = Object.values(indexes)

    // "one membership per user per workspace" — the database-level authority
    // (its uniqueness is proven by the E11000 test above).
    const compound = allIndexes.find((key) =>
      key.some(([field]) => field === 'workspaceId'),
    )
    expect(compound).toEqual([
      ['workspaceId', 1],
      ['userId', 1],
    ])

    // "list my workspaces" queries by user alone; the compound index cannot
    // serve that (workspaceId is its prefix), so a separate index must exist.
    const userIndex = allIndexes.find(
      (key) => key.length === 1 && key[0]?.[0] === 'userId',
    )
    expect(userIndex).toEqual([['userId', 1]])
  })
})
