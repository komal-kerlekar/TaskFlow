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
- Phase 3 in progress: Milestones 1–3 complete — Milestone 1 (2026-12-02) user foundation and password security; Milestone 2 (2026-12-14) sessions, authentication APIs, CSRF/CORS, rate limiting; Milestone 3 (2026-12-21) frontend authentication with Redux Toolkit, login/registration, protected routes, logout, and frontend tests (ADR-011). Milestone 4 (Google OIDC) not started.
