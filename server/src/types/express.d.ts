import 'express-serve-static-core'
import type { WorkspaceAccess } from '../modules/workspaces/workspace.authz.js'

/**
 * Extra request data added in Phase 5, Milestone 5.1.
 *
 * `workspaceAccess` is written by the `requireWorkspace` middleware
 * (modules/workspaces/workspace.authz.ts) once the caller's membership and
 * role in the `:id` workspace are resolved; workspace-scoped handlers read
 * it through `getWorkspaceAccess(req)`. Declaring it here gives
 * `req.workspaceAccess` a real type instead of `any`, the same approach
 * used for the session fields in express-session.d.ts.
 */
declare module 'express-serve-static-core' {
  interface Request {
    workspaceAccess?: WorkspaceAccess
  }
}
