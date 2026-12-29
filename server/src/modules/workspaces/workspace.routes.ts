import { Router } from 'express'
import { z } from 'zod'
import { createRateLimiter } from '../../middleware/rate-limit.js'
import { UNAUTHENTICATED_BODY, validationErrorBody } from '../auth/auth.routes.js'
import { getWorkspaceAccess, requireWorkspace, WORKSPACE_NOT_FOUND_BODY } from './workspace.authz.js'
import {
  createWorkspace,
  deleteWorkspace,
  getWorkspace,
  listWorkspacesForUser,
  toWorkspaceSummary,
  updateWorkspace,
} from './workspace.service.js'

/**
 * Workspace APIs (Milestone 5.1): `/api/v1/workspaces` — mounted by
 * createApp AFTER the global CSRF middleware, so every unsafe request here
 * already carries a valid token (the same rule as the auth routers).
 *
 * Authorization (docs/API_STANDARDS.md §13): list and create resolve only
 * the session; every `/:id` route runs behind `requireWorkspace(minRole)`
 * from workspace.authz.ts, which answers 401 (no session), 404 (missing
 * workspace or non-member — indistinguishable) and 403 (member below the
 * required role) before the handler runs. The handler then reads the
 * resolved membership via `getWorkspaceAccess(req)`.
 *
 * Rate limiting (approved M5.1 decision 6): workspace creation is limited
 * to 10 per hour per client IP, with the same in-memory, per-instance
 * counters as docs/API_STANDARDS.md §11. The limiter runs at route level,
 * after global CSRF: tokenless requests never consume budget, every
 * request that reaches this handler does — successes included.
 */

/** Workspace creation: 10 per hour per client IP. */
const CREATE_WINDOW_MS = 60 * 60 * 1000
const CREATE_MAX_ATTEMPTS = 10

export function createWorkspaceRouter(): Router {
  const router = Router()

  const createLimiter = createRateLimiter({
    windowMs: CREATE_WINDOW_MS,
    max: CREATE_MAX_ATTEMPTS,
  })

  /**
   * POST /api/v1/workspaces — create a workspace owned by the caller.
   * 201 WorkspaceSummary | 400 (with details) | 401 | 403 CSRF | 429
   * The owner membership is created together with the workspace (service).
   */
  router.post('/', createLimiter, async (req, res) => {
    const userId = req.session.userId
    if (userId === undefined) {
      res.status(401).json(UNAUTHENTICATED_BODY)
      return
    }

    try {
      const workspace = await createWorkspace(userId, req.body)
      res.status(201).json(workspace)
    } catch (error) {
      if (error instanceof z.ZodError) {
        res.status(400).json(validationErrorBody(error))
        return
      }
      throw error // unexpected → centralized error handler (500)
    }
  })

  /**
   * GET /api/v1/workspaces — every workspace the caller belongs to, each
   * with the caller's role (oldest first).
   * 200 WorkspaceSummary[] | 401
   */
  router.get('/', async (req, res) => {
    const userId = req.session.userId
    if (userId === undefined) {
      res.status(401).json(UNAUTHENTICATED_BODY)
      return
    }

    res.status(200).json(await listWorkspacesForUser(userId))
  })

  /**
   * GET /api/v1/workspaces/:id — one workspace, including the caller's
   * role so the client can decide which actions to offer.
   * 200 WorkspaceSummary | 401 | 404 (missing or non-member)
   */
  router.get('/:id', requireWorkspace('member'), async (req, res) => {
    const access = getWorkspaceAccess(req)

    const workspace = await getWorkspace(access.workspaceId)
    if (workspace === null) {
      // Deleted between the membership check and this read: same body as
      // every other workspace 404.
      res.status(404).json(WORKSPACE_NOT_FOUND_BODY)
      return
    }

    res.status(200).json(toWorkspaceSummary(workspace, access.role))
  })

  /**
   * PATCH /api/v1/workspaces/:id — partial update of name/description.
   * Admin or owner (approved M5.1 permission matrix); `{}` is a valid no-op.
   * 200 WorkspaceSummary | 400 (with details) | 401 | 403 | 404
   */
  router.patch('/:id', requireWorkspace('admin'), async (req, res) => {
    const access = getWorkspaceAccess(req)

    try {
      const workspace = await updateWorkspace(access.workspaceId, req.body)
      if (workspace === null) {
        // Deleted between the membership check and this write (or a
        // leftover membership): same body as every other workspace 404.
        res.status(404).json(WORKSPACE_NOT_FOUND_BODY)
        return
      }
      res.status(200).json(toWorkspaceSummary(workspace, access.role))
    } catch (error) {
      if (error instanceof z.ZodError) {
        res.status(400).json(validationErrorBody(error))
        return
      }
      throw error // unexpected → centralized error handler (500)
    }
  })

  /**
   * DELETE /api/v1/workspaces/:id — hard delete of the workspace and all
   * of its memberships (owner only; approved M5.1 decision 7 — no archive
   * in the MVP; docs/DATABASE.md §9 notes the Phase 6 project cascade).
   * 204 (no body) | 401 | 403 | 404
   */
  router.delete('/:id', requireWorkspace('owner'), async (req, res) => {
    const access = getWorkspaceAccess(req)

    await deleteWorkspace(access.workspaceId)
    res.status(204).end()
  })

  return router
}
