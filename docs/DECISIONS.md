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

## ADR-010 — Authentication APIs and rate limiting (Milestone 2.4)
- **Status:** Accepted
- **Date:** 2026-12-14
- **Context:** Milestone 2 closes with the authentication endpoints. `docs/PHASE_0_FINAL_DECISIONS.md` §6 deferred "auth rate limiting" to "Before Phase 3" without deciding its parameters, and the endpoint design, error shapes, and rate-limit storage/keying needed approval before implementation (the CSRF token-transport question had already been settled in M2.3).
- **Decision:** Expose `POST /api/v1/auth/register`, `POST /api/v1/auth/login`, `POST /api/v1/auth/logout`, and `GET /api/v1/auth/me`. Registration auto-logs-in using the same lifecycle as login: regenerate the session ID, write `userId`, and issue a fresh CSRF token (session-fixation defense; a pre-login token cannot survive the privilege change). Logout answers `204 No Content` and expires both cookies after destroying the session. Validation failures return `400` with field-level `details: [{ path, message }]` inside the standard error object; every failed login returns one byte-identical generic `401` body. Rate limiting uses an in-memory fixed-window counter per application instance, keyed by client IP, mounted at route level after CSRF (token-rejected requests do not consume budget): login 10 attempts per 15 minutes, registration 10 attempts per hour, all attempts counted including successes, rejected requests answered with `429` and `Retry-After`. Limits are code constants with no environment override and no disable flag.
- **Alternatives:** No auto-login after registration (an explicit login step); `200` or `404`-style logout responses; generic `400` without field details; registering under `/api/v1/users`; `express-rate-limit` or another package (its default store is also in-memory — a dependency without a storage change); a MongoDB-backed limiter store (survives restarts, but adds complexity and a store read on every request); per-email or per-account keying (lets an attacker deliberately exhaust a victim's quota); no rate limiting until Phase 3.
- **Consequences:** Zero new dependencies and no new environment variables. The limiter's per-instance, in-memory state means counters reset on restart and are not shared across processes — documented as acceptable for the single-instance MVP and as a shared-store requirement for multi-instance deployment; client keying via `req.ip` inherits the existing `trust proxy` deployment prerequisite. Registration reveals email existence through `409`, accepted because email verification remains deferred. Auto-login removes an explicit post-registration login step from Milestone 3's frontend flow. The §6 rate-limiting deferral is now settled by this ADR.

## ADR-011 — Frontend authentication architecture (Milestone 3)
- **Status:** Accepted
- **Date:** 2026-12-21
- **Context:** Milestone 3 implements the frontend half of ADR-008. The approved M3 plan settled the tooling (D3) and behavioral decisions (D1–D7), but the architecture itself — state shape, session restoration, route protection, credential handling, DevTools exposure, logout semantics, and test strategy — needs a durable record next to ADR-004 (RTK used selectively) and ADR-010 (the endpoints this client consumes).
- **Decision:**
  1. **Redux Toolkit authentication state.** One `auth` slice holds `{ user: SafeUser | null, restoreStatus: 'idle' | 'pending' | 'succeeded' | 'failed' }`. Four `createAsyncThunk`s (`restoreSession`, `login`, `register`, `logout`) call plain service functions. Rejected thunks carry a serializable `RejectedAuthError { status?, message?, details?, retryAfter? }` where a present `status` means "the server answered" and an absent one means "the request never arrived" — the distinction the D4/D5 behaviors depend on. Submission and field errors are never reducers; they stay in component state (ADR-004: local UI state stays local).
  2. **Server-side session as the authentication authority.** The client never holds a token: the HTTP-only `taskflow.sid` cookie is the only credential, and `GET /api/v1/auth/me` is the single source of truth for `state.auth.user`. Requests use relative `/api/v1` URLs with `credentials: 'include'` (D1 adds a dev-only Vite proxy so local development stays same-origin without touching the server's CORS policy). A `401` from `/me` during boot means "signed out" — a normal outcome, not an error.
  3. **SafeUser-only client state.** Redux stores only SafeUser fields (id, displayName, email, provider, timestamps). Passwords, session IDs, and CSRF tokens never enter Redux, `localStorage`, or `sessionStorage`; tests assert the exact state keys and that `localStorage` stays empty after login.
  4. **Native fetch service layer with CSRF handling.** A hand-rolled `request<T>` in `services/api.ts` (no axios): prefixes `/api/v1`, sends `credentials: 'include'`, attaches `X-CSRF-Token` read from the readable `taskflow.csrf` transport cookie on unsafe methods only, maps `204 → undefined`, parses the error envelope into `ApiError { status, message, details?, retryAfter? }` (Retry-After parsed as whole seconds), and lets network failures propagate raw so callers can distinguish "server said no" from "never arrived". `services/authApi.ts` exposes exactly four plain functions: `register`, `login`, `logout`, `me`.
  5. **Boot-time session restoration.** `App` dispatches `restoreSession` exactly once on mount and gates the router until `restoreStatus` resolves: pending → full-screen Spinner, failed → full-page ErrorState with Retry (D4), succeeded → router mounts (no shell flash for signed-out visitors). A `createAsyncThunk` `condition` allows the restore only from `idle`/`failed`, so StrictMode's double mount produces a single `/me` request.
  6. **Protected/public route architecture.** A pathless `RequireAuth` route wraps the app shell (signed-out → `Navigate /login` with `location.state.from` preserved); `RedirectIfAuthenticated` wraps `/login` and `/register` (authenticated → back to `from` `{pathname, search, hash}` or `/`, with `replace` so the auth URL leaves history); the 404 route stays inside the shell. Guards are navigation UX only — the backend authorizes every protected request (SECURITY §3).
  7. **Local form state and credential handling.** Login and registration keep `values`, `fieldErrors`, `formError`, and `isSubmitting` in component state; passwords exist only there and transiently in the thunk argument. Client validation (`pages/authForm.ts`, pure functions) mirrors the server's Zod schemas. Error mapping: `400` details → per-field errors with focus moved to the first invalid field, generic server `401` message, `409` server message, `429` server message plus `Retry-After` formatted as seconds/minutes, network failure → generic connection message. Submit buttons disable and swap labels while pending, with an `isSubmitting` guard against duplicate submissions.
  8. **Redux DevTools action sanitization.** `createAsyncThunk` exposes its argument as `meta.arg`, which DevTools would log for `login`/`register`. `configureStore` installs a native RTK `devTools.actionSanitizer` (`sanitizeAuthAction` in `store/index.ts`) that redacts `meta.arg.password` on the `auth/login/*` and `auth/register/*` action families before the extension records the action. Email and display name stay visible (non-secrets, useful when debugging). Residual exposure: the password exists transiently inside the in-memory action object — inherent to thunks; any future logger must reuse the sanitizer.
  9. **Logout behavior (D5).** `204` and `401`/`403` clear `state.auth.user` (the session is gone, or already gone) and `RequireAuth` performs the redirect; network and `5xx` keep the user signed in and surface an error. The Sidebar renders client-written messages (network → connection message; `5xx` → generic, because the server's `5xx` body is raw in development and generic in production — neither is user-facing) in a `role="alert"` region, disables the button (`Signing out…`) while pending, and guards against duplicate dispatches.
  10. **Testing approach (D3, D6).** Vitest + jsdom + React Testing Library + user-event as `client/` devDependencies; tests colocated with source; `src/test/renderApp.tsx` renders real routes with a fresh store and `MemoryRouter`; `fetch` is mocked per test with `vi.stubGlobal` (no frontend test performs real network I/O or touches a backend); plain vitest assertions without jest-dom; `test.server.deps.inline: ['@reduxjs/toolkit']` lets the DevTools wiring test re-evaluate RTK under `vi.resetModules`. The backend's `taskflow_test` rules apply to `server/` only. Full detail: `docs/TESTING.md` §7.
- **Alternatives:** RTK Query for auth flows (deferred per ADR-004 — one-shot flows gain little from a cache; revisit when server-data needs are established); storing a JWT or any token in localStorage (rejected by ADR-008 — would move session authority into script-accessible storage); React Context for auth (viable in size, but forfeits the DevTools sanitizer required by decision 8 and the ADR-004 direction); axios (an extra dependency for what `request<T>` does in small code); form state in Redux (serializes credentials into global state for no shared-state benefit); no action sanitizer (passwords would be visible in the DevTools action log); redirect-on-error logic inside components instead of route guards (guards centralize the `from`/redirect contract); jest-dom matchers (not needed for current assertions).
- **Consequences:** Redux holds a *cache* of the server's decision, never authority — a stale `user` can affect navigation only, never data access, because the server re-checks every request. One shared restore gate prevents per-route auth flicker and duplicate `/me` calls, at the cost of a full-page Spinner/ErrorState before the router mounts (approved D4). DevTools is safe to open during login by default, but the guarantee is scoped to the two redacted action families — future thunks carrying secrets must extend `sanitizeAuthAction`. Form-level error mapping lives separately in `authForm.ts` (forms) and the Sidebar (logout) because the failure semantics differ (redirecting away vs. staying signed in) — deliberate, not duplication. The frontend suite is fully hermetic (mocked fetch, jsdom); live end-to-end verification stays manual until a later E2E tooling decision (`docs/TESTING.md` §2). No runtime dependency was added for auth beyond Redux Toolkit and react-redux themselves.
