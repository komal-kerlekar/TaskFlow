import type { NextFunction, Request, Response } from 'express'
import { isValidObjectId } from 'mongoose'
import { UNAUTHENTICATED_BODY } from '../auth/auth.routes.js'
import type { WorkspaceRole } from './workspace-membership.model.js'
import { findMembershipRole } from './workspace.service.js'

/**
 * Workspace authorization (Milestone 5.1): the `requireWorkspace` route
 * middleware factory and the role ranking behind the approved permission
 * matrix (Owner > Admin > Member).
 *
 * Every `/:id` workspace route runs behind `requireWorkspace(minRole)`,
 * which answers in this order — before any handler runs:
 *
 * 1. `401` when the session has no user (the same body as the auth
 *    endpoints, docs/API_STANDARDS.md §11).
 * 2. `404` when the id is malformed, the workspace does not exist, OR the
 *    caller is not a member. All three are deliberately indistinguishable
 *    (approved M5.1 decision 3): a non-member must not be able to learn
 *    that a workspace exists.
 * 3. `403` when the caller IS a member but their role is below `minRole` —
 *    one fixed body; membership itself is not a secret.
 *
 * Only after passing all three is `req.workspaceAccess` set and the real
 * handler run.
 */

/** Owner > admin > member — the approved M5.1 permission matrix order. */
const ROLE_RANK: Record<WorkspaceRole, number> = {
  member: 0,
  admin: 1,
  owner: 2,
}

/** True when `actual` satisfies a requirement of `required`. */
export function roleAtLeast(actual: WorkspaceRole, required: WorkspaceRole): boolean {
  return ROLE_RANK[actual] >= ROLE_RANK[required]
}

/** The one body every workspace 404 returns (non-member and unknown alike). */
export const WORKSPACE_NOT_FOUND_BODY = { error: { message: 'Workspace not found' } } as const

/** The one body every workspace role denial returns. */
export const WORKSPACE_FORBIDDEN_BODY = {
  error: { message: "You don't have permission to do that" },
} as const

/** The membership resolved by `requireWorkspace` for the current request. */
export interface WorkspaceAccess {
  workspaceId: string
  role: WorkspaceRole
}

/**
 * Read the access `requireWorkspace` attached to the request. Every caller
 * runs behind that middleware, so an unset value is a programming error —
 * it throws (→ centralized handler, 500) rather than silently authorizing
 * or faking a 404.
 */
export function getWorkspaceAccess(req: Request): WorkspaceAccess {
  const access = req.workspaceAccess
  if (access === undefined) {
    throw new Error('workspaceAccess was read before requireWorkspace ran')
  }
  return access
}

/**
 * Route middleware factory: resolve the caller's membership in the `:id`
 * workspace and require at least `minRole`; on success attach
 * `{ workspaceId, role }` to `req.workspaceAccess`.
 */
export function requireWorkspace(minRole: WorkspaceRole) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.session.userId
      if (userId === undefined) {
        res.status(401).json(UNAUTHENTICATED_BODY)
        return
      }

      const workspaceId = req.params.id
      // A malformed id means "no such workspace" — never a CastError/500.
      if (typeof workspaceId !== 'string' || !isValidObjectId(workspaceId)) {
        res.status(404).json(WORKSPACE_NOT_FOUND_BODY)
        return
      }

      const role = await findMembershipRole(workspaceId, userId)
      // Non-member and nonexistent are deliberately indistinguishable.
      if (role === null) {
        res.status(404).json(WORKSPACE_NOT_FOUND_BODY)
        return
      }

      if (!roleAtLeast(role, minRole)) {
        res.status(403).json(WORKSPACE_FORBIDDEN_BODY)
        return
      }

      req.workspaceAccess = { workspaceId, role }
      next()
    } catch (error) {
      next(error)
    }
  }
}
