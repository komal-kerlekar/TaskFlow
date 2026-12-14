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
- Frontend component test tooling: not yet selected; introduce when a component behavior needs automated coverage.
