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
