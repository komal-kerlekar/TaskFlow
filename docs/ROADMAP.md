# TaskFlow Development Roadmap

This roadmap is an overview. Work proceeds one small task at a time with developer approval. Each phase may be subdivided further before implementation.

**MVP boundary (approved 2026-11-22):** the initial MVP covers **Phases 0–7 + the basic comments functionality from Phase 8 + deployment, README, and demo from Phase 11** (including lightweight pre-deployment security/dependency checks and accessibility checks). Remaining functionality in Phases 8–11 is post-MVP. Details: `docs/PHASE_0_FINAL_DECISIONS.md`.


## Phase 0 — Product and planning
**Complete — 2026-11-22.** Approved decisions recorded in `docs/PHASE_0_FINAL_DECISIONS.md`.
- Confirm MVP scope and feature priorities
- Confirm architecture and technology decisions
- Establish documentation and agent instructions
- Define initial design direction

## Phase 1 — Project foundation
**Complete — 2026-11-26.**
- Initialize repository and Git
- Set up frontend (React, TypeScript, Vite)
- Configure Tailwind
- Establish minimal frontend structure and scripts
- Set up backend (Node.js, Express, TypeScript) in a separate approved step
- Establish environment configuration and safe `.env.example`
- Verify development scripts and basic app startup
- Add only the directories/files needed at each step

## Phase 2 — Backend foundation
**Complete — 2026-11-29.**
- Backend entry points and app/server separation
- Configuration/environment validation
- MongoDB connection
- Basic health endpoint
- Central error handling
- Logging and request handling foundations

## Phase 3 — Authentication and account foundation
**In progress — delivered as four approved milestones (ADR-008).**
- **Milestone 1 — User foundation and password security: complete (2026-12-02).** User model, email normalization and uniqueness, input validation, Argon2id hashing and verification, user service, backend tests.
- **Milestone 2 — Session and backend authentication: complete (2026-12-14).** Express Session, MongoDB session store, secure cookies, registration/login/logout/current-user APIs, CSRF protection, rate limiting, CORS, backend authentication tests.
- **Milestone 3 — Frontend authentication: complete (2026-12-21).** Redux Toolkit authentication state, authentication initialization, login and registration screens, protected routes, backend session integration, logout, loading and error states, sidebar identity (ADR-011).
- **Milestone 4 — Google OIDC sign-in: complete (2026-12-27).** Configuration and environment rules, OIDC flow (state, nonce, S256 PKCE), identity validation with strict `email_verified` and no account auto-merge, account creation and password-gated linking, session establishment, fixed OAuth result handling in the frontend, and backend/frontend tests (ADR-012).
- Carried across milestones: authentication/session strategy (ADR-008), logout behavior, protected routes, authorization foundations, and a final security review.

## Phase 4 — Frontend foundation and application shell
**Complete — 2026-11-29.**
- Design tokens and reusable UI primitives
- Routing
- Layouts and navigation
- Responsive behavior
- Loading/error/empty states
- Shared state foundation, including Redux Toolkit only where appropriate

## Phase 5 — Workspaces and membership
- Workspace creation and management
- Membership model
- Role and permission rules
- Workspace switching
- Invitation system — deferred (post-MVP)
- Cross-workspace authorization tests

## Phase 6 — Projects
- Project CRUD and lifecycle
- Project membership/access
- Project overview
- Tests

## Phase 7 — Boards and tasks
- Board and column/status design
- Task CRUD
- Task assignment
- Priority and due dates
- Drag-and-drop ordering and persistence
- Search/filtering
- Tests and manual verification

## Phase 8 — Collaboration
**MVP:** basic comments only. **Post-MVP:** activity history and real-time updates.
- Comments
- Activity history
- Socket.IO authentication and authorized room design
- Real-time board/task updates
- Conflict/error behavior

## Phase 9 — Productivity features
**Post-MVP.**
- Notifications
- Calendar/list views
- Search improvements
- Analytics dashboard

## Phase 10 — AI assistant
**Post-MVP.**
- Evaluate use case and provider/cost/privacy
- Server-side integration
- Suggested task generation and breakdown
- Progress summaries
- Validation and user approval before applying suggestions

## Phase 11 — Quality and deployment
**MVP in this phase:** test coverage for critical flows, lightweight pre-deployment security/dependency checks, accessibility checks, deployment, README, screenshots, and demo. **Post-MVP:** deep performance review, Docker, CI/CD (only if needed or explicitly approved).
- Test coverage for critical flows
- Security review
- Performance review
- Responsive/accessibility review
- Docker if useful
- CI/CD
- Deployment
- README, screenshots, demo, and portfolio presentation

## Phase gate
Do not start a new phase until the current milestone is reviewed, manually tested, and approved by the developer. Scope may be adjusted based on learning, time, complexity, and actual project needs.
