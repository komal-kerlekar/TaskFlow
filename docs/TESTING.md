# TaskFlow Testing Strategy

Testing will be introduced progressively. The project should not rely exclusively on manually clicking through the application.


## 1. Testing goals
- Catch regressions early.
- Verify business rules and permissions.
- Confirm API behavior and validation.
- Verify critical user journeys.
- Make refactoring safer.

## 2. Test levels
### Unit tests
Test small, isolated functions and service/business logic. Examples: validation helpers, task-priority rules, permission checks.

### Integration tests
Test interactions between components such as API routes, middleware, services, and database operations using an appropriate test setup.

### Frontend component tests
Test meaningful component behavior, interactions, form validation, and state changes.

### End-to-end tests
Later, test critical user journeys from the browser: registration/login, workspace creation, project creation, and task management.

## 3. Testing principles
- Test behavior, not implementation details.
- Cover successful paths and relevant failure paths.
- Include unauthorized and forbidden cases for protected resources.
- Test input validation and edge cases.
- Avoid brittle tests tied to internal component structure.
- Keep tests deterministic; avoid dependence on live external APIs.
- Use test configuration and test data separate from development/production data.
- Never run tests against a production database.

## 4. Minimum verification for a coding task
Depending on the task, run:
- TypeScript type checking
- Linting
- Build
- Relevant unit/integration tests
- Manual test steps

Do not report a check as passed if it was not run. Record any unavailable check and why.

## 5. Test data
Use clearly identified test fixtures or seed data. Do not use real personal information or secrets. Clean up test-created data safely and only in the test environment.

## 6. Tool selection (selected 2026-12-02, ADR-009)
- **Vitest** is the backend test runner (`server/` package). Chosen for native TypeScript/ESM support, minimal configuration, and compatibility with the Vite-based frontend toolchain.
- Run all backend tests: `npm test` in `server/`. Watch mode: `npx vitest` in `server/`. Type checking includes tests: `npm run typecheck` (uses `server/tsconfig.test.json`).
- **Test database:** tests may only use a MongoDB database named `taskflow_test`. `server/tests/helpers/test-db.ts` refuses any other database name (including the development `taskflow` database) when connecting and again before clearing data, and never includes the URI in error messages (it may contain credentials). Test files run sequentially (`fileParallelism: false`); the database-connected test files each clear the collections they use (`users`, `sessions`) before and after they run, leaving no test data behind.
- **Supertest** (added 2026-12-11, Milestone 2) is the HTTP-level test client: it drives real Express apps in-process without opening ports.
- **Session tests** (`server/tests/session/session.test.ts`): cookie behavior, persistence, and store writes are verified against the exported session-middleware factory with small probe routes (the auth endpoints are covered separately in `server/tests/auth/auth.routes.test.ts`); one test also drives the health endpoint through the full `createApp` pipeline. The session store writes to `taskflow_test` because it reuses the test connection — these tests double as proof that no second connection exists. The test fixture `SESSION_SECRET` is obviously fake and exists only in test code.
- **Authentication service tests** (`server/tests/auth/auth.service.test.ts`): real users in `taskflow_test` exercise successful authentication, wrong passwords, unknown emails, passwordless (Google-shaped) accounts, and two corrupt stored hashes (parser-rejected and native-layer-rejected) proving authentication fails closed. One focused test spies on `argon2.verify` (call-through, restored afterwards) to prove the dummy verification *runs* for unknown emails and passwordless accounts — timing itself is never asserted, because no demonstrable timing guarantee is claimed.
- **Authentication API tests** (`server/tests/auth/auth.routes.test.ts`): drive the real `createApp` pipeline with Supertest. Registration covers auto-login (session bound to the new user), SafeUser-only responses with an Argon2id hash stored, duplicate email → 409 (case-insensitive), field-level `400` details, stripped client-supplied identity fields, and CSRF `403`. Login covers the byte-identical generic `401` for wrong password, unknown email, and passwordless accounts, session-ID and CSRF-token rotation (the pre-login session and token are gone from the store), and rate limiting. Logout covers `204`, session document destroyed, both cookies expired, and the old pair rejected afterwards. `GET /me` covers `200`/`401` and stale-session cleanup after account deletion. Rate-limit cases deliberately send invalid bodies so attempts are counted while validation fails before any Argon2 hashing; a fresh app per test gives each test empty limiter state.
- **CSRF tests** (`server/tests/security/csrf.test.ts`): probe apps built from the exported middleware factories (session + CSRF, writing to `taskflow_test` sessions) cover token issuance, session binding, persistence, per-session uniqueness, safe-method access, every rejection class (missing, invalid, mismatched cookie/header/session, malformed), and the timing-safe comparison. Full-`createApp` tests pin the middleware order: preflight answers before sessions run, unsafe requests hit CSRF before routes, and an approved-origin POST still needs a token. The timing-safe requirement is observed by partially mocking `node:crypto`: the mock delegates to the real `timingSafeEqual`, and calls are attributed by 64-character token buffers because cookie-signature validation also uses that function elsewhere in the process.
- **CORS tests** (`server/tests/security/cors.test.ts`): a bare app (no session, no database) verifies credentialed grants to the approved origin, absent grants for unapproved origins, no wildcard ever, explicit methods/headers, 204 preflights both approved and unapproved, and header behavior without an `Origin`.
- **Rate-limiter tests** (`server/tests/security/rate-limit.test.ts`): no database and no Argon2 — the limiter runs in front of a tiny probe app with a dummy route. They cover the 429 envelope, `Retry-After` bounds, window expiry (short real windows instead of fake timers), per-IP independence, and per-instance state (no module-level counters that could leak between applications or be reset by tests).
- **CLIENT_URL validation tests** (`server/tests/config/config.client-url.test.ts`): pure-function coverage of origin validation — path/query/fragment/credentials rejected, development default, production required, and error messages that never echo the received value.
- **Google OIDC tests** (Milestone 4, `server/tests/auth/google.routes.test.ts`, `oidc.test.ts`, `oauth.transaction.test.ts`, and `server/tests/config/config.google.test.ts`): everything runs offline against the injected-fetch fixture (`tests/helpers/fixture-oidc.ts`) with locally RSA-signed ID tokens — no test can contact live Google. The route suite drives the real `createApp` pipeline and covers the start (state/nonce/S256 PKCE in the authorization URL, transaction bound to the session user, `302`), discovery failure → fixed `?auth=google-failed` without logging the cause, rate limiting (start and callback), every callback rejection class (missing/duplicate/mismatched `state`, replayed callbacks, missing/late/duplicate codes, `iss`/`aud`/`exp`/`nonce`/signature/`email_verified`/claim-shape attacks via the fixture builder), the five fixed `?auth=` outcome codes, account creation vs. `googleId`-primary sign-in vs. email conflict (no auto-merge), the password-gated link flow (CSRF, generic `401`, `409` already linked, email match, conditional `googleId` write, same-`sub` idempotency), and the M4.4 XHR JSON variant (`200 { authorizationUrl }`, fixed `503` on discovery failure, all gates still first — the plain `302` tests prove the browser path is unchanged). `oauth.transaction.test.ts` pins the TTL/single-use/consume-on-failure semantics; `config.google.test.ts` pins the all-or-none environment rules and redirect-URI validation (production `https`, exact callback path).

## 7. Frontend testing (Milestone 3 — selected 2026-12-15, ADR-011)
- **Tooling:** Vitest (the same runner) with a jsdom environment, React Testing Library, and `@testing-library/user-event`, installed as `client/` devDependencies. The jsdom environment is configured globally in `client/vite.config.ts` (`test.environment: 'jsdom'`). The project does not use vitest globals, so `client/src/test/setup.ts` (registered via `setupFiles`) calls RTL's `afterEach(cleanup)` explicitly — without it, RTL's automatic cleanup would never register.
- **Commands:** run all frontend tests with `npm test` in `client/` (vitest run); watch mode with `npx vitest` in `client/`. `npm run build` in `client/` runs `tsc -b` first, and `tsconfig.app.json` includes `src`, so tests are type-checked too. Linting is `npm run lint` (oxlint).
- **Structure (colocated per decision D6):** tests live next to their source — `services/api.test.ts`, `services/authApi.test.ts`, `store/index.test.ts`, `store/authSlice.test.ts`, `pages/authForm.test.ts`, `pages/oauthResult.test.ts`, `pages/LoginPage.test.tsx`, `pages/RegisterPage.test.tsx`, `pages/OverviewPage.test.tsx`, `pages/SettingsPage.test.tsx`, `layouts/Sidebar.test.tsx`, `layouts/AppLayout.test.tsx` — 133 tests across 12 files after Milestone 4.4 (the OAuth landing reader, the Overview outcome banners, and the Settings Google-link card).
- **Conventions:**
  - `client/src/test/renderApp.tsx` renders the real route tree with a fresh Redux store and a `MemoryRouter`, with an option to preload an authenticated user; the app boot component is deliberately not rendered, so each test controls session state itself instead of triggering a `/me` request.
  - `fetch` is replaced per test with `vi.fn` plus `vi.stubGlobal`; no frontend test performs real network I/O or contacts a backend, and assertions pin the URL, method, and call count.
  - Plain vitest assertions (`toBeTruthy`, `toBeNull`, `textContent`, `toHaveBeenCalled*`) — jest-dom is deliberately not installed; add it only if assertions become repetitive.
  - Prefer role/name queries (`getByRole`) over class or structure queries; mobile-drawer tests scope with `within(dialog)` because desktop and drawer Sidebar instances can both be in the DOM (CSS, not JavaScript, hides the desktop one).
  - Client validation helpers are tested as pure functions (`pages/authForm.test.ts`), independent of rendering.
  - The DevTools-sanitizer wiring test needs `test.server.deps.inline: ['@reduxjs/toolkit']` in `vite.config.ts`: RTK otherwise loads once as a native module, which defeats `vi.resetModules`. The comment in the config explains this.
  - Some test files still carry a per-file `// @vitest-environment jsdom` pragma from before the global setting; it is redundant and harmless.
- The backend rules in §6 (sequential files, the `taskflow_test` database guard) apply to `server/` only; frontend tests never open a database connection.
