# TaskFlow — Phase 0 Final Decisions

**Status:** Approved 2026-11-22 — closes Phase 0.
**Summary record also logged as:** ADR-007 in `docs/DECISIONS.md`.

This file records decisions approved at the close of Phase 0. It is a decision record, not a specification: requirements live in `docs/PRD.md`, feature behavior in `docs/FEATURES.md`, architecture in `docs/ARCHITECTURE.md`, and sequencing in `docs/ROADMAP.md`.

## 1. MVP scope (included)

- User registration, login, and logout
- Protected routes and authentication
- Workspaces
- Workspace membership and roles
- Projects
- Project tasks
- Kanban board
- Drag-and-drop task movement with persisted ordering
- Task assignment
- Task priorities
- Due dates
- Basic comments
- Basic search and filtering
- Loading, empty, success, and error states
- Critical-path testing
- Deployment, README, and portfolio demonstration

Also part of the MVP (confirmed at Phase 0 close): accessibility checks throughout implementation, and lightweight security and dependency checks before deployment. Deep performance review and optimization are post-MVP.

Roadmap mapping: MVP = Phases 0–7 + the basic comments functionality from Phase 8 + deployment, README, and demo from Phase 11.

## 2. Features deferred beyond the MVP

Not to be included in the initial implementation unless explicitly approved:

- File attachments
- Password reset via email
- Email-based invitations
- Email notifications
- In-app notifications
- Real-time updates (Socket.IO)
- Activity history
- List view and search improvements
- Calendar view
- Analytics dashboard
- Saved views
- Subtasks and checklists
- AI assistant
- Dark theme implementation
- Docker and CI/CD (unless needed or explicitly approved)
- Deep performance review and optimization

These features may remain in the roadmap; the core MVP is implemented first.

## 3. Approved product decisions (initial MVP)

- **Workspace roles:** Owner, Admin, Member.
- **Project access:** workspace-derived — all workspace members can access workspace projects according to their role; no separate project-level membership initially.
- **Task assignee:** single assignee.
- **Project–board relationship:** one primary Kanban board per project.
- **User profile:** basic — view account details and edit display name.
- **Invitations:** email-based invitations deferred; no invitation system yet.
- **Password reset:** deferred until email delivery is configured.
- **File attachments:** post-MVP.
- **Comments:** included in MVP.
- **Activity history:** post-MVP.
- **Notifications:** post-MVP.
- **Calendar and analytics:** post-MVP.
- **List view and search improvements:** post-MVP (basic search and filtering remains in MVP).

## 4. Approved design direction

- Modern, clean, professional SaaS design; calm and focused visual personality.
- Light theme initially.
- Neutral surfaces and a restrained brand accent.
- Clear typography and visual hierarchy; consistent spacing.
- Subtle borders and restrained shadows; carefully designed reusable UI components.
- Responsive layouts; accessible interactions and visible focus states.

Avoid: excessive gradients, glassmorphism everywhere, excessive shadows, unnecessary rounded elements, emoji used as interface icons, generic template-like dashboards, cluttered interfaces, unnecessary animations, low-contrast text, overdesign.

Specific design-system decisions (exact colors, fonts, icon library, component styling) are made when the frontend design phase begins.

## 5. Development workflow and agent rules

Governed by `AGENTS.md` and `docs/WORKFLOW.md`. Reaffirmed at Phase 0 close:

- One explicitly approved task at a time; keep tasks small and focused; no large batches of code or files.
- No autonomous advancement to the next task or phase; no unrequested features; no unnecessary dependencies.
- Explain important technical decisions and trade-offs; write readable, junior-developer-friendly code; clarity over cleverness.
- No material architectural decisions without approval; ask before installations, destructive actions, significant configuration changes, migrations, or deployments.
- Do not modify unrelated files; test what is implemented and report exactly what was tested; never claim verification that was not performed.
- Wait for approval before proceeding to the next task.

## 6. Decisions intentionally deferred to their relevant phases

| Decision | Deferred to |
|---|---|
| Permission matrix details (beyond the Owner/Admin/Member roles) | Phase 5 |
| Membership joining mechanism (no invitation system in MVP) | Phase 5 |
| Board column model, task status representation, ordering persistence strategy | Phase 7 |
| API prefix, success/error response envelope, logging, CORS, health endpoint | Phase 2 (backend setup) |
| Auth/session strategy, password hashing, validation library, auth rate limiting | Before Phase 3 |
| Test tooling selection | Before Phase 3 (first phase requiring tests) |
| Package manager, lint/format tooling, Node version, Tailwind version | Phase 1 (project setup) |
| RTK Query adoption | Before the first data-heavy feature (≈ Phase 5–6) |
| Pagination, sorting, and filtering conventions | Before the first list endpoint |
| Real-time event and room design | Phase 8 (post-MVP) |
| Notification events/channels; email provider | When the first email-gated feature is scheduled (post-MVP) |
| File attachment provider | Post-MVP, when scheduled |
| Dark theme, E2E testing framework, Docker/CI/CD | Post-MVP |
| AI provider evaluation | Phase 10 (post-MVP) |
