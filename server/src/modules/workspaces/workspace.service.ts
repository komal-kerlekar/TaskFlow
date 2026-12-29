import { isValidObjectId } from 'mongoose'
import {
  Workspace,
  type IWorkspace,
  type WorkspaceDocument,
} from './workspace.model.js'
import {
  WorkspaceMembership,
  type WorkspaceRole,
} from './workspace-membership.model.js'
import { createWorkspaceSchema, updateWorkspaceSchema } from './workspace.validation.js'

/**
 * Workspace service (Milestone 5.1): create/list/get/update/delete plus the
 * membership role lookup used by `workspace.authz.ts`.
 *
 * The `userId` arguments always come from the server-side session — never
 * from a request body. Validation lives in workspace.validation.ts (Zod
 * strips unknown fields); invalid input surfaces as ZodError, which the
 * routes map to HTTP 400.
 */

/**
 * Workspace as returned by the API: a plain object with a string id plus
 * the requesting user's role, which the caller needs to decide which
 * actions to offer. There is no field for an "owner id" — ownership is a
 * membership role (docs/DECISIONS.md M5.1).
 */
export interface WorkspaceSummary {
  _id: string
  name: string
  description?: string
  role: WorkspaceRole
  createdAt: Date
  updatedAt: Date
}

/** Project a document down to the safe API shape. */
export function toWorkspaceSummary(
  workspace: WorkspaceDocument,
  role: WorkspaceRole,
): WorkspaceSummary {
  return {
    _id: workspace._id.toString(),
    name: workspace.name,
    description: workspace.description,
    role,
    createdAt: workspace.createdAt,
    updatedAt: workspace.updatedAt,
  }
}

/**
 * Create a workspace and the creator's `owner` membership together.
 *
 * The membership is part of the creation: a workspace without its owner
 * membership would be unreachable. The MongoDB deployment used by
 * development and tests is a standalone server, which does not support
 * transactions (verified for the approved M5.1 decision 1), so instead of
 * a transaction the service inserts the workspace first and removes it
 * again if the membership insert fails. If even that cleanup fails, the
 * original error is still the one reported and the leftover workspace has
 * no members — invisible to every list.
 *
 * Invalid input throws ZodError (HTTP 400 in the route).
 */
export async function createWorkspace(
  userId: string,
  input: unknown,
): Promise<WorkspaceSummary> {
  const data = createWorkspaceSchema.parse(input)

  const workspace = await Workspace.create({
    name: data.name,
    description: data.description,
  })

  try {
    await WorkspaceMembership.create({ workspaceId: workspace._id, userId, role: 'owner' })
  } catch (error) {
    // Best-effort rollback — see the doc comment above.
    try {
      await Workspace.deleteOne({ _id: workspace._id })
    } catch {
      // Ignore: the original error below is still reported.
    }
    throw error
  }

  return toWorkspaceSummary(workspace, 'owner')
}

/**
 * Every workspace the user is a member of, oldest first, each with the
 * user's role. Memberships whose workspace document has disappeared (the
 * rare partial delete) are skipped rather than surfaced as broken entries.
 */
export async function listWorkspacesForUser(userId: string): Promise<WorkspaceSummary[]> {
  const memberships = await WorkspaceMembership.find({ userId }).sort({ createdAt: 1 })
  if (memberships.length === 0) {
    return []
  }

  const workspaces = await Workspace.find({ _id: { $in: memberships.map((m) => m.workspaceId) } })
  const byId = new Map(workspaces.map((workspace) => [workspace._id.toString(), workspace]))

  const summaries: WorkspaceSummary[] = []
  for (const membership of memberships) {
    const workspace = byId.get(membership.workspaceId.toString())
    if (workspace !== undefined) {
      summaries.push(toWorkspaceSummary(workspace, membership.role))
    }
  }
  return summaries
}

/**
 * One workspace document for a caller who already passed the membership
 * check (or for internal use). A malformed id means "no such workspace"
 * rather than a CastError, matching findUserById.
 */
export async function getWorkspace(workspaceId: string): Promise<WorkspaceDocument | null> {
  if (!isValidObjectId(workspaceId)) {
    return null
  }
  return Workspace.findById(workspaceId)
}

/**
 * Apply a partial update (Zod: every field optional; `{}` is a valid
 * no-op). Returns the updated document, or null when the id is malformed
 * or the workspace no longer exists (a delete that raced this request).
 * Unknown input fields are stripped by validation before anything is
 * written; `runValidators` re-applies the schema bounds at the database
 * layer as well (docs/DATABASE.md: validate at both levels).
 */
export async function updateWorkspace(
  workspaceId: string,
  input: unknown,
): Promise<WorkspaceDocument | null> {
  if (!isValidObjectId(workspaceId)) {
    return null
  }
  const data = updateWorkspaceSchema.parse(input)

  const fields: Partial<Pick<IWorkspace, 'name' | 'description'>> = {}
  if (data.name !== undefined) {
    fields.name = data.name
  }
  if (data.description !== undefined) {
    fields.description = data.description
  }

  if (Object.keys(fields).length === 0) {
    // Empty patch: return the current document instead of sending an
    // empty $set to MongoDB.
    return Workspace.findById(workspaceId)
  }

  return Workspace.findOneAndUpdate(
    { _id: workspaceId },
    { $set: fields },
    // Mongoose 9 deprecated `new: true`; `returnDocument: 'after'` returns
    // the updated document (and null when it no longer exists).
    { returnDocument: 'after', runValidators: true },
  )
}

/**
 * Hard-delete a workspace and every membership in it (approved M5.1
 * decision 7 — no archive in the MVP; Phase 6 must extend this cascade to
 * project data once projects exist).
 *
 * The workspace document goes first, then its memberships: if the second
 * delete fails, the orphaned memberships are invisible (every list joins
 * through the workspace) and a retry still completes the cleanup —
 * whereas deleting memberships first could strand an ownerless workspace
 * that nobody could ever manage or delete again.
 */
export async function deleteWorkspace(workspaceId: string): Promise<void> {
  if (!isValidObjectId(workspaceId)) {
    return
  }
  await Workspace.deleteOne({ _id: workspaceId })
  await WorkspaceMembership.deleteMany({ workspaceId })
}

/**
 * The caller's role in a workspace, or null when the user is not a member
 * or either id is malformed. Used by `requireWorkspace` before any
 * workspace-scoped handler runs (docs/API_STANDARDS.md §13).
 */
export async function findMembershipRole(
  workspaceId: string,
  userId: string,
): Promise<WorkspaceRole | null> {
  if (!isValidObjectId(workspaceId) || !isValidObjectId(userId)) {
    return null
  }
  const membership = await WorkspaceMembership.findOne({ workspaceId, userId }).select('role')
  return membership === null ? null : membership.role
}
