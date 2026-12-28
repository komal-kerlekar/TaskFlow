# TaskFlow Feature Catalog

This document describes planned features. It is not permission to implement everything at once. Feature work must follow `docs/ROADMAP.md` and the developer's current approved task.

MVP scope and deferrals are recorded in `docs/PHASE_0_FINAL_DECISIONS.md`; features not listed there as MVP are deferred and must not be implemented without explicit approval.


## 1. Accounts and authentication
- Registration and sign-in
- Secure password hashing
- Logout and session/token handling
- Google OIDC sign-in (part of MVP scope per ADR-008; ADR-012)
- Google account linking — attach a Google identity to an existing password account after confirming the current password; no unlinking in the MVP scope
- Basic account profile (view account details, edit display name); broader settings post-MVP
- Password reset flow — deferred until email delivery is configured (post-MVP)
- Authentication-protected routes
- Backend authorization checks

**Implementation status (Phase 3):** Milestones 1–4 complete — Milestone 1: user foundation and password security; Milestone 2: sessions, authentication APIs (registration with auto-login, login, logout, current user), CSRF protection, restricted CORS, and authentication rate limiting; Milestone 3: frontend authentication (Redux Toolkit state, login and registration screens, protected routes, session restoration, logout, sidebar identity — ADR-011); Milestone 4 (2026-12-27): Google OIDC sign-in (state, nonce, S256 PKCE; strict `email_verified`; no account auto-merge; `googleId` as primary identity), password-gated account linking, Google sign-in buttons on login/registration, the Settings "Google account" card, and fixed OAuth result handling on the frontend (`?auth=` failure codes and `?linked=1`, consumed once and cleaned — ADR-012). Deferred beyond MVP, not cancelled: mandatory email verification (ADR-008).

## 2. Workspaces
- Create, rename, and manage workspaces
- Workspace owner
- Workspace membership
- Roles and permission rules
- Invitation system — deferred (post-MVP); no invitation system in the initial MVP
- Workspace switching

## 3. Projects
- Create, edit, archive, and delete projects according to permissions
- Project name, description, status, and dates as appropriate
- Workspace-derived access (approved): all workspace members can access workspace projects according to their role; no project-level membership initially
- Project overview and progress

## 4. Kanban boards
- Board with configurable columns/statuses, within defined product limits if needed
- Create, rename, reorder, and manage columns
- Move tasks between columns
- Drag-and-drop task and column ordering
- Persist ordering in the database
- Handle failed updates without leaving UI and server state inconsistent

## 5. Tasks
- Create, read, update, and delete tasks
- Title and description
- Status
- Priority
- Single assignee (approved)
- Due date
- Labels/tags
- Optional start date
- Subtasks/checklists, planned for a later iteration
- Task detail view
- Task activity history, planned for a later iteration
- Task search and filtering

## 6. Collaboration
- Workspace/project membership
- Task comments
- Activity history (post-MVP)
- Real-time board updates using Socket.IO, in a later phase
- Notifications, in a later phase

## 7. Views and productivity
- Kanban view as the primary task view
- List view (post-MVP)
- Calendar view (post-MVP)
- Search and filters — basic search and filtering (MVP)
- Sort options
- Saved views (post-MVP; only if useful and approved)

## 8. Dashboard and analytics

**Post-MVP.**
- Projects overview
- Task counts by status
- Completed and overdue tasks
- Progress summaries
- Charts and trends after core data is stable

## 9. File attachments

**Post-MVP.**
- Attach files to tasks where appropriate
- Use external storage rather than storing large files directly in MongoDB documents
- Validate file type and size
- Protect attachment access according to project/workspace permissions

## 10. AI project assistant — later phase
Potential features:
- Convert a project brief into suggested tasks
- Break a task into subtasks
- Draft task descriptions
- Summarize project progress
- Suggest priorities based on user-provided project context
- Identify potential deadline risks using transparent criteria

AI-generated content must be clearly presented as suggestions. Users should review and approve it before creating or changing project data. Do not send unnecessary personal, private, or sensitive data to external AI services.

## 11. Feature implementation principles
- Define acceptance criteria before implementation.
- Validate inputs on the server.
- Enforce permissions on the server, not only in the UI.
- Include loading, empty, success, and error states.
- Add tests for important behavior.
- Keep features modular and avoid overengineering.
