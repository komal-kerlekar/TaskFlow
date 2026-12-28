# TaskFlow

TaskFlow is a modern, collaborative project-management SaaS application for organizing workspaces, projects, tasks, teams, and progress. It is an original portfolio project inspired by the general problem space of tools such as Trello and Notion, not a copy of their interfaces or branding.


## Product goals
- Help individuals and teams organize projects and work.
- Make task ownership, priorities, deadlines, and progress clear.
- Support collaboration within shared workspaces.
- Provide a polished, responsive, accessible user experience.
- Demonstrate sound full-stack engineering through modular architecture, security, testing, and deployment.
- Introduce AI assistance only after the core product is reliable and useful.

## Planned technology stack
- Frontend: React, TypeScript, Vite, Tailwind CSS
- Client state: Redux Toolkit, used selectively for shared application state
- Backend: Node.js, Express, TypeScript, Zod (validation), Argon2 (password hashing)
- Database: MongoDB, Mongoose
- API: REST initially
- Future real-time features: Socket.IO
- Future charts: Recharts
- Future file storage: Cloudinary or another approved storage provider
- Testing: Vitest for backend and frontend tests; React Testing Library + user-event for component tests (ADR-011)
- Deployment: hosting providers chosen and verified when deployment phase begins

See `docs/TECH_STACK.md` for details and rationale.

## Development principles
- Build from scratch; do not copy an existing clone's codebase.
- Work in small, approved steps.
- Understand generated code before accepting it.
- Prefer modular, maintainable, straightforward implementations.
- Avoid premature complexity, microservices, and unnecessary dependencies.
- Test each milestone before moving forward.
- Keep secrets out of source control.

## Documentation
- `AGENTS.md` — persistent instructions for coding agents
- `docs/PRD.md` — product requirements
- `docs/FEATURES.md` — feature scope and behavior
- `docs/ARCHITECTURE.md` — system architecture
- `docs/TECH_STACK.md` — technology choices
- `docs/WORKFLOW.md` — implementation workflow
- `docs/SECURITY.md` — security expectations
- `docs/DATABASE.md` — database modeling principles
- `docs/API_STANDARDS.md` — REST API conventions
- `docs/TESTING.md` — testing strategy
- `docs/ROADMAP.md` — phases and milestones
- `docs/DECISIONS.md` — architectural decision log
- `docs/PHASE_0_FINAL_DECISIONS.md` — approved Phase 0 decisions record

## Status
- Phase 0 complete (2026-11-22): planning and decisions recorded in `docs/PHASE_0_FINAL_DECISIONS.md`.
- Phase 1 complete (2026-11-26): repository, React/TypeScript/Vite frontend, Tailwind CSS, Express/TypeScript backend foundation.
- Phase 2 complete (2026-11-29): environment validation, MongoDB connection, health endpoint, logging, graceful-shutdown handlers.
- Phase 4 complete (2026-11-29): design tokens, UI primitives, routing, application shell, placeholder pages (light theme).
- Phase 3 in progress: Milestones 1–4 complete — Milestone 1 (2026-12-02) user foundation and password security; Milestone 2 (2026-12-14) sessions, authentication APIs, CSRF/CORS, rate limiting; Milestone 3 (2026-12-21) frontend authentication with Redux Toolkit, login/registration, protected routes, logout, and frontend tests (ADR-011); Milestone 4 (2026-12-27) Google OIDC sign-in and password-gated account linking, the Google sign-in buttons and linking UI, and fixed OAuth result handling on the frontend (ADR-012).

## Google sign-in setup (development)
Google sign-in is optional in development and **required in production** (the server refuses to start there without it). To enable it locally:

1. In [Google Cloud Console](https://console.cloud.google.com/) create or open a project, then **APIs & Services → Credentials → Create credentials → OAuth client ID** of type **Web application**.
2. Add one **Authorized redirect URI** with exactly this value:
   `http://localhost:3000/api/v1/auth/google/callback`
   (`3000` is the backend `PORT`; the path must be exactly `/api/v1/auth/google/callback`.)
3. Configure the OAuth consent screen — **External** with your Google account listed under **Test users** is enough while developing.
4. Copy the client ID and secret into `server/.env` (placeholders only live in `server/.env.example` — never commit real values):
   ```dotenv
   GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
   GOOGLE_CLIENT_SECRET=replace-with-your-client-secret
   GOOGLE_REDIRECT_URI=http://localhost:3000/api/v1/auth/google/callback
   ```
5. Restart the backend.

Notes: all three variables must be set together (partially set fails startup with a clear message); with none set in development the feature is simply off — the Google endpoints are not mounted and the "Continue with Google" link answers 404 until you configure them. `CLIENT_URL` (`http://localhost:5173`) needs no Google configuration; the browser follows the server's redirect to Google and back.
