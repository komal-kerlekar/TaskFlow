import mongoose from 'mongoose'

/**
 * A user's role inside one workspace (Milestone 5.1, approved permission
 * matrix): owner > admin > member. The ranking is applied in application
 * code (`workspace.authz.ts`); this file only stores and constrains values.
 */
export type WorkspaceRole = 'owner' | 'admin' | 'member'

/** The stored shape of a workspace membership (timestamps added by Mongoose). */
export interface IWorkspaceMembership {
  workspaceId: mongoose.Types.ObjectId
  userId: mongoose.Types.ObjectId
  role: WorkspaceRole
  createdAt: Date
  updatedAt: Date
}

export type WorkspaceMembershipDocument = mongoose.HydratedDocument<IWorkspaceMembership>

const workspaceMembershipSchema = new mongoose.Schema<IWorkspaceMembership>(
  {
    workspaceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Workspace',
      required: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    role: {
      type: String,
      enum: ['owner', 'admin', 'member'],
      required: true,
    },
  },
  {
    timestamps: true,
  },
)

// Database-level authority for "one membership per user per workspace": a
// race that slips past application code still cannot create a duplicate
// (reported as MongoDB error 11000, the same pattern as the email index).
workspaceMembershipSchema.index({ workspaceId: 1, userId: 1 }, { unique: true })

// Serves "list my workspaces" (query by userId alone). The compound index
// above cannot serve it, because userId is not its prefix.
workspaceMembershipSchema.index({ userId: 1 })

export const WorkspaceMembership = mongoose.model<IWorkspaceMembership>(
  'WorkspaceMembership',
  workspaceMembershipSchema,
)
