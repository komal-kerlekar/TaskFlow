import mongoose from 'mongoose'

/**
 * The stored shape of a TaskFlow workspace (Milestone 5.1). Timestamps are
 * added by Mongoose. Ownership is deliberately NOT stored here: it lives in
 * the WorkspaceMembership collection (one membership per user per workspace,
 * each with a role), so role changes never rewrite this document and the
 * workspace itself has no single "ownerId" field to leak or race over.
 */
export interface IWorkspace {
  name: string
  description?: string
  createdAt: Date
  updatedAt: Date
}

export type WorkspaceDocument = mongoose.HydratedDocument<IWorkspace>

const workspaceSchema = new mongoose.Schema<IWorkspace>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      // Database-level backstop for the Zod rules (workspace.validation.ts):
      // 2–100 characters. Control characters are rejected by Zod only, the
      // same division of labor as displayName/email on the User model.
      minlength: 2,
      maxlength: 100,
    },
    description: {
      type: String,
      // Optional by design: a workspace may have no description. An empty
      // string is allowed and simply reads as "no description".
      trim: true,
      maxlength: 500,
    },
  },
  {
    timestamps: true,
  },
)

export const Workspace = mongoose.model<IWorkspace>('Workspace', workspaceSchema)
