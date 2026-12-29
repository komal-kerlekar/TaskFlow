# TaskFlow Database Design Guidelines

MongoDB with Mongoose is the planned persistence layer. The final schema design will be made incrementally as feature requirements and access patterns are implemented.


## 1. Planned domain entities
Potential core entities:
- User
- Workspace
- WorkspaceMembership (or an equivalent membership representation)
- Project
- Board
- BoardColumn/status
- Task
- Comment
- Invitation
- Notification
- ActivityEvent

These are conceptual entities, not a requirement to create all models immediately. Some entities may be embedded or combined based on access patterns and requirements.

## 2. Modeling principles
- Design around access patterns and ownership boundaries.
- Avoid unbounded arrays in documents.
- Use references for independently queried or potentially large collections where appropriate.
- Embed small, bounded data when it improves atomicity and access efficiency.
- Define indexes based on actual query patterns.
- Avoid excessive indexes that increase write cost.
- Use unique constraints where required, while handling duplicate-key errors properly.
- Keep timestamps where useful.
- Validate at both request and database/schema levels as appropriate.
- Do not rely on a model reference alone for authorization.

## 3. Tenant/workspace isolation
Workspace data must be scoped correctly. Every operation involving workspace-owned data should verify the authenticated user's membership and permission. Query filters should include the relevant ownership/workspace boundary where appropriate, not only a document ID.

## 4. Ordering and Kanban movement
Board and task ordering will require a deliberate persistence strategy. Do not implement ordering with ad hoc client-only values. Discuss the ordering representation, update behavior, concurrency implications, and rollback/error behavior before implementing drag-and-drop persistence.

## 5. Schema changes
- Make schema changes only as part of an approved task.
- Explain compatibility and migration/cleanup implications.
- Never delete or transform user data without explicit approval.
- Seed data should be clearly identified as development/test data.

## 6. Privacy and data minimization
Store only data needed for the product. Define deletion/retention behavior when relevant. Avoid storing sensitive data unnecessarily.

## 7. Implemented model: User (Phase 3, Milestone 1)
Implemented in `server/src/modules/users/user.model.ts`. Registration and login endpoints are later milestones — today the model, validation, password hashing, user service, and (Milestone 2) the password authentication service (`server/src/modules/auth/auth.service.ts`) exist. Password hashes are read from this collection by exactly one function, `findUserCredentialsByEmail` (authentication-only); ordinary lookups such as `findUserById` never select the hash.

| Field | Type | Notes |
|---|---|---|
| `displayName` | string | Required; trimmed; 2–64 characters |
| `email` | string | Required; maximum 254 characters; stored normalized (trimmed, lowercased); **unique index** — the database-level authority for one account per email (case variants collide too) |
| `passwordHash` | string | Argon2id hash; `select: false` (excluded from queries unless explicitly requested); conditionally required — required for `provider: "local"`, absent for Google accounts (Milestone 4 creates them without a password); stripped from JSON by the schema's `toJSON` transform |
| `provider` | enum `local` / `google` | How the account was created; defaults to `local` |
| `googleId` | string (optional) | Google subject ID; written by Google sign-in and account linking (Milestone 4), never overwritten once set; unique + sparse index so local accounts never collide |
| `createdAt`, `updatedAt` | dates | Added by Mongoose `timestamps: true` |

Validation layering: Zod schemas (`user.validation.ts`) validate and normalize input at the service boundary — Zod is where email *format* and length rules live. Mongoose validators act as a database-level backstop for what they declare: required fields, `displayName` length (2–64), `email` maximum length (254), and the `provider` enum — the schema does not validate email format. The unique index enforces uniqueness. Duplicate-key errors (MongoDB code 11000) on the email index are mapped to a typed `DuplicateEmailError` in the service; conflicts on other indexes are not — there is no racy "check, then insert" pre-query.

## 8. Session store: `sessions` collection (Phase 3, Milestone 2)
Created and managed by the `connect-mongo` session store (`server/src/middleware/session.ts`) — **not** a Mongoose domain model, and never queried directly by application code.

| Field | Type | Notes |
|---|---|---|
| `_id` | string | The session ID (the value carried, signed, in the `taskflow.sid` cookie) |
| `session` | string/object | Serialized session data; currently only `userId` once a user logs in (Milestone 2, later task) |
| `expires` | date | Expiry timestamp; the store creates a TTL index so expired sessions are removed automatically |

- The store reuses the existing Mongoose connection (`mongoose.connection.getClient()`) — it never receives the MongoDB URI and never opens a second connection. Sessions live in whichever database Mongoose is connected to: `taskflow` in development, `taskflow_test` in tests.
- Because `saveUninitialized` and `resave` are disabled, requests that do not modify the session write nothing to this collection.
- Test files that create sessions clear the `sessions` collection before and after they run (same safety-guarded helper used for `users`).

## 9. Implemented models: Workspace and WorkspaceMembership (Phase 5, Milestone 5.1)

Implemented in `server/src/modules/workspaces/workspace.model.ts` and `server/src/modules/workspaces/workspace-membership.model.ts`. Ownership is modeled as membership, not as a field on the workspace: a workspace document has no `ownerId`, and every permission decision reads a `WorkspaceMembership` — so role changes never rewrite the workspace itself.

### `workspaces`

| Field | Type | Notes |
|---|---|---|
| `name` | string | Required; trimmed; 2–100 characters |
| `description` | string (optional) | Trimmed; at most 500 characters; an empty string means "no description" |
| `createdAt`, `updatedAt` | dates | Added by Mongoose `timestamps: true` |

### `workspacememberships`

| Field | Type | Notes |
|---|---|---|
| `workspaceId` | ObjectId → `Workspace` | Required |
| `userId` | ObjectId → `User` | Required |
| `role` | enum `owner` / `admin` / `member` | Required; the approved M5.1 permission matrix (Owner > Admin > Member) |
| `createdAt`, `updatedAt` | dates | Added by Mongoose `timestamps: true` |

Indexes:
- `{ workspaceId: 1, userId: 1 }` **unique** — the database-level authority for "one membership per user per workspace" (a race that slips past application code still cannot create a duplicate; duplicates surface as MongoDB error 11000).
- `{ userId: 1 }` — serves the "list my workspaces" query; the compound index cannot, because `userId` is not its prefix.

Validation layering follows the User model: Zod (`workspace.validation.ts`) validates and normalizes at the service boundary — name and description length, control characters in the name, and stripping of unknown fields (an injected `ownerId`, `role` or `_id` never reaches the database). Mongoose is the database-level backstop for what it declares: required fields, `name` 2–100, `description` ≤ 500, and the `role` enum.

Creation atomicity (approved M5.1 clarification): the owner membership is part of creating a workspace. The MongoDB deployment used by development and tests is a standalone server, which does not support transactions, so `createWorkspace` inserts the workspace first and removes it again if the membership insert fails (best-effort rollback). If that cleanup itself fails, the original error is still reported and the leftover workspace has no members — invisible to every list. A future deployment with transactions can replace this with a single transaction.

Deletion (approved M5.1 decision 7): hard delete, Owner-only, no archive. The workspace document is removed first, then all of its memberships (workspace-first so a partial failure leaves only invisible orphan memberships, never an ownerless workspace). **Phase 6 must extend this cascade to associated project data** when workspace deletion is implemented alongside projects; in M5.1 a workspace contains no project documents.
