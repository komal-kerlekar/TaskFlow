# TaskFlow Architectural Decision Log

Record significant decisions here. Small implementation details do not need an entry. When a decision changes, add a new entry explaining the change rather than silently rewriting history.


## Decision template

### ADR-XXX — [Short title]
- **Status:** Proposed / Accepted / Superseded
- **Date:** YYYY-MM-DD
- **Context:** Why a decision is needed
- **Decision:** What was chosen
- **Alternatives:** What was considered
- **Consequences:** Benefits, costs, trade-offs, and future implications

---


## ADR-001 — Modular monolith for initial architecture
- **Status:** Accepted
- **Context:** The project needs clear separation of concerns without unnecessary operational complexity.
- **Decision:** Start with a separate frontend and backend, with the backend organized into domain modules. Do not start with microservices.
- **Alternatives:** Microservices, a single combined application, or a less structured backend.
- **Consequences:** Easier local development and deployment; module boundaries must be maintained as the application grows.

## ADR-002 — React with TypeScript
- **Status:** Accepted
- **Context:** The developer already knows React and wants to strengthen TypeScript skills while building a maintainable project.
- **Decision:** Use React and TypeScript for the frontend and TypeScript for the backend.
- **Alternatives:** JavaScript-only implementation.
- **Consequences:** Better type checking and editor support; additional typing and configuration overhead that the developer will learn.

## ADR-003 — Tailwind CSS as the styling framework
- **Status:** Accepted
- **Context:** TaskFlow should have a distinctive modern SaaS UI and avoid looking like a copied template.
- **Decision:** Use Tailwind CSS. Do not add Bootstrap to this project.
- **Alternatives:** Bootstrap, custom CSS-only approach, component-library-first approach.
- **Consequences:** Flexible styling and responsive utilities; maintain a consistent design system and avoid excessive or inconsistent utility combinations.

## ADR-004 — Redux Toolkit used selectively
- **Status:** Accepted
- **Context:** TaskFlow will have shared state across users, workspaces, projects, tasks, and collaborative features, but not every UI state needs global management.
- **Decision:** Use Redux Toolkit for shared client/application state when justified. Use React local state for local UI interactions. Evaluate RTK Query when API data needs are clear.
- **Alternatives:** React state/context only; global Redux for all state; separate state and server-cache libraries.
- **Consequences:** Practical Redux experience and centralized shared state, while avoiding unnecessary global state and duplicated server data.

## ADR-005 — MongoDB with Mongoose
- **Status:** Accepted
- **Context:** The project is intended to use the MERN stack and requires flexible project/task data modeling.
- **Decision:** Use MongoDB and Mongoose. Design schemas incrementally around access patterns and authorization boundaries.
- **Alternatives:** SQL database, MongoDB without Mongoose.
- **Consequences:** Flexible document model; requires deliberate relationship, indexing, validation, and consistency design.

## ADR-006 — Incremental AI-assisted development
- **Status:** Accepted
- **Context:** AI coding agents can generate large changes quickly, but the developer wants to understand the code and prevent uncontrolled scaffolding.
- **Decision:** Use agents for small approved tasks. Inspect, review, understand, test, and commit each milestone before proceeding.
- **Alternatives:** Autonomous generation of the entire application; manual-only implementation.
- **Consequences:** Slower than blind generation but improves learning, code quality, control, and interview readiness.

## ADR-007 — Phase 0 MVP scope and product decisions
- **Status:** Accepted
- **Date:** 2026-11-22
- **Context:** Phase 0 required closing the remaining scope and product decisions before implementation could begin.
- **Decision:** Approve the initial MVP scope (authentication; workspaces with Owner/Admin/Member roles; workspace-derived project access; projects; single-assignee tasks on one Kanban board per project with persisted ordering; priorities; due dates; basic comments; basic search and filtering; UI states; critical-path testing; deployment with README and demo), defer the listed features beyond the MVP (attachments, email invitations/reset/notifications, in-app notifications, real-time updates, activity history, list/calendar views, analytics, saved views, subtasks, AI, dark theme, Docker/CI/CD, deep performance review), and adopt the approved design direction (modern clean professional SaaS design, light theme, restrained brand accent).
- **Alternatives:** A broader MVP including collaboration extras; postponing scope decisions until later phases; one separate ADR per product decision.
- **Consequences:** Detailed approved decisions are recorded in `docs/PHASE_0_FINAL_DECISIONS.md`, and the roadmap marks the MVP boundary. Deferred features may be revisited only for a concrete technical or product reason and with explicit approval.

## ADR-008 — Authentication strategy: server-side sessions, Argon2id, Google OIDC
- **Status:** Accepted
- **Date:** 2026-12-02
- **Context:** Phase 3 requires an authentication architecture covering email/password registration and login, Google sign-in, protected routes, and secure API access. The "auth/session strategy" and "password hashing" decisions deferred by `docs/PHASE_0_FINAL_DECISIONS.md` §6 had to be settled before implementation.
- **Decision:** Use server-side sessions (Express Session with a MongoDB store via `connect-mongo`, secure HTTP-only cookies with appropriate SameSite/Secure settings) instead of JWT. Hash passwords with Argon2id using the maintained `argon2` package with explicit OWASP parameters (19 MiB memory, 2 iterations, 1 degree of parallelism, 32-byte hash). Implement authentication in four milestones: (1) user foundation and password security, (2) sessions and backend authentication APIs, (3) frontend authentication with Redux Toolkit and protected routes, (4) Google OpenID Connect sign-in (scopes `openid`, `email`, `profile`) that establishes the same session as password login. Google OIDC is part of MVP scope. Mandatory email verification and password reset remain deferred to post-MVP — deferred, not cancelled; Google's verified-email claim must not automatically verify password-based accounts.
- **Alternatives:** JWT-based authentication; bcrypt or a different Argon2 library; implementing all four milestones at once; excluding Google sign-in from the MVP.
- **Consequences:** Sessions keep revocation state server-side and avoid browser token-handling complexity; adds `express-session`/`connect-mongo` dependencies in Milestone 2. Argon2id is memory-hard and current best practice. The four-milestone split keeps each step small and reviewable. The User schema reserves `provider` and `googleId` for Milestone 4 without implementing account linking yet.

## ADR-009 — Validation and testing tooling for Phase 3
- **Status:** Accepted
- **Date:** 2026-12-02
- **Context:** `docs/PHASE_0_FINAL_DECISIONS.md` §6 deferred the "validation library" and "test tooling selection" decisions to before Phase 3. Milestone 1 needs runtime input validation and an executable test suite.
- **Decision:** Use Zod for backend validation schemas — the single source of truth for input rules and normalization, reusable later by API middleware — with Mongoose schema validators as a database-level backstop. Use Vitest for backend tests, running against a dedicated local MongoDB database named `taskflow_test` guarded by a hard database-name safety check that refuses to touch any other database.
- **Alternatives:** Hand-written validation helpers with no library; Joi; express-validator; Jest; node:test; mongodb-memory-server.
- **Consequences:** One small, actively maintained dependency each; Zod schemas derive TypeScript types via `z.infer`. Backend tests require the local MongoDB service to be running. The safety check makes it structurally impossible for the test suite to modify or drop development data.
