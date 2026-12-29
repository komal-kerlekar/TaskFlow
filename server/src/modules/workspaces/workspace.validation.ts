import { z } from 'zod'

/**
 * Workspace input validation (Milestone 5.1). Approved M5.1 rules: name
 * 2–100 characters, optional description of at most 500 characters. Like
 * every schema in this codebase, Zod strips unknown fields, so an injected
 * `ownerId`, `role` or `_id` never reaches the database — ownership is
 * assigned by the server, never taken from the request body.
 *
 * An empty description is valid and means "no description".
 */

/**
 * Control characters (newline, tab, null byte, other Cc-category code points)
 * are rejected anywhere in the name — the same rule as displayName. Ordinary
 * spaces, including repeated internal ones, remain valid.
 */
export const workspaceNameSchema = z
  .string()
  .trim()
  .min(2)
  .max(100)
  .refine((value) => !/[\p{Cc}]/u.test(value), {
    message: 'Workspace name must not contain control characters',
  })

/** Optional free text: trimmed, at most 500 characters. Newlines are allowed. */
export const workspaceDescriptionSchema = z.string().trim().max(500)

export const createWorkspaceSchema = z.object({
  name: workspaceNameSchema,
  description: workspaceDescriptionSchema.optional(),
})

export type CreateWorkspaceInput = z.infer<typeof createWorkspaceSchema>

/**
 * Partial update: every field optional, so `{}` is a valid no-op PATCH
 * (the service then skips the database write entirely).
 */
export const updateWorkspaceSchema = z.object({
  name: workspaceNameSchema.optional(),
  description: workspaceDescriptionSchema.optional(),
})

export type UpdateWorkspaceInput = z.infer<typeof updateWorkspaceSchema>
