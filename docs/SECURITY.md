# TaskFlow Security Guidelines

Security must be considered at every feature boundary. These guidelines are a baseline for a learning/portfolio application and do not constitute a production security audit.


## 1. Secrets and configuration
- Never hardcode credentials, API keys, JWT secrets, database credentials, or private tokens.
- Use environment variables for local development and a secure secret manager/environment configuration for deployment.
- Commit only `.env.example` files containing placeholders.
- Ensure `.env`, private keys, credentials, and secret-bearing files are ignored by Git.
- Never expose backend secrets to frontend environment variables or browser code.

## 2. Authentication
- Hash passwords with a suitable password-hashing algorithm and maintained library; never store plaintext passwords.
- Use a well-considered authentication/session strategy and document it before implementation.
- Validate authentication credentials and handle invalid/expired credentials consistently.
- Protect sensitive account actions.
- Avoid leaking whether an account exists where it creates unnecessary enumeration risk.
- Implementation status (Phase 3, Milestone 1): passwords are hashed with Argon2id via the maintained `argon2` package using explicit OWASP parameters (19 MiB memory, 2 iterations, 1 degree of parallelism, 32-byte hash). Hash protection: hashes are excluded from queries by default (`select: false`); JSON serialization strips the hash (`toJSON` transform); and `createUser` returns a `SafeUser` object that has no hash field by construction. Email uniqueness is enforced by a database index, and duplicate-email conflicts are surfaced as a typed service error.

Implementation status (Phase 3, Milestone 2 — password authentication service): password hashes are retrieved by exactly one function — the authentication-only `findUserCredentialsByEmail`, which returns a minimal `{ id, email, passwordHash }` object and never a Mongoose document — and consumed only by `authenticate()` in `server/src/modules/auth/auth.service.ts`. Ordinary user retrieval (`findUserById`) never selects the hash, so no serialization path can expose it. `authenticate()` is the single entry point for password checks and returns `SafeUser | null`; for unknown emails and passwordless accounts it runs one verification against a precomputed dummy Argon2id hash so those cases perform comparable CPU work and fail identically with a generic error. Limitations are documented at the service: the database lookup still differs between existing and missing accounts, so timing is not perfectly equalized and no timing claim is tested. Verification failures — including corrupt stored hashes — fail closed as invalid credentials; database errors are never swallowed, so an outage still surfaces as a server error rather than a wrong password.

Implementation status (Phase 3, Milestone 2 — session infrastructure): sessions are server-side (Express Session) with a MongoDB store (`connect-mongo`) that reuses the existing Mongoose connection — no second database connection and no separately read MongoDB URI. The session cookie is named `taskflow.sid` and is HTTP-only, SameSite=Lax, Path=/, with a 7-day lifetime and `Secure` in production only. `SESSION_SECRET` signs the cookie: required in every environment, minimum 32 characters, validated at startup, and never logged or printed in error messages. `resave`, `saveUninitialized`, and `rolling` are disabled, so requests that never modify the session write nothing to the store. CSRF protection and restricted CORS are implemented as described in §5; the authentication endpoints and rate limiting are implemented as described below. Known limitation: in production behind a TLS-terminating reverse proxy, Express must be configured to trust the proxy before secure cookies are emitted; this is a deployment-time requirement, not needed in local development.

Implementation status (Phase 3, Milestone 2 — authentication APIs): four password endpoints exist under `/api/v1/auth` — `POST /register` (creates a local account and immediately signs the user in), `POST /login`, `POST /logout`, and `GET /me` (full request/response details in `docs/API_STANDARDS.md` §11). Identity is resolved only from the server-side session (`req.session.userId`); request bodies and headers are never trusted as identity, and unknown input fields are stripped by validation before anything is persisted. Login and registration both regenerate the session ID before writing `userId` (session-fixation defense) and issue a fresh CSRF token, so a pre-login token cannot survive the privilege change; logout destroys the session document and expires both cookies (`204 No Content`), after which the old cookie pair can neither authenticate nor pass CSRF validation. `GET /me` answers `401` for a missing session and also for a session whose account no longer exists (the stale session is destroyed and its cookie expired). Failed logins always return one byte-identical generic `401` body: unknown email, wrong password, and passwordless accounts are indistinguishable, backed by the dummy-verification behavior described above. Responses only ever carry `SafeUser` data — no password hashes and no session internals. Known limitations: there is no account lockout (abuse is bounded by the per-IP rate limiting in §5), and registration reveals email existence through `409` — accepted until the deferred email-verification feature exists.

Implementation status (Phase 3, Milestone 3 — frontend authentication): the browser holds only `SafeUser` data in Redux (`state.auth.user`) plus a restore-status flag — no password, session ID, or CSRF token is ever written to Redux, `localStorage`, or `sessionStorage` (tests assert the exact state keys and that `localStorage` remains empty after login). The server-side session stays the sole authority: the client bootstraps with `GET /me`, treats `401` as "signed out", and the route guards (`RequireAuth`, `RedirectIfAuthenticated`) are navigation UX only — every protected API call is still authorized server-side (§3). Requests use same-origin relative URLs with `credentials: 'include'`; unsafe methods echo the session's CSRF token in `X-CSRF-Token`, read from the transport-only `taskflow.csrf` cookie, and the token is never stored in application state. Redux DevTools actions for `login`/`register` pass through an action sanitizer that redacts the password before the extension records the action; residual exposure: the password exists transiently in the in-memory thunk argument (inherent to `createAsyncThunk`), so any future logger must reuse the sanitizer. Error display: HTTP failures surface the server's message, whose content is governed by §8 (generic in production, detailed only in development), while network failures and logout `5xx` failures use client-written generic messages — a test pins that the server's `5xx` body cannot leak through the logout path. `429` responses are surfaced with the `Retry-After` value formatted for humans. Known limitations: client-side validation is a convenience mirror of the server's Zod schemas (the server remains the validator of record; a mismatch surfaces as a `400` field error), and client-side route guards and disabled buttons are usability features, never security controls.

Implementation status (Phase 3, Milestone 4 — Google OIDC, ADR-012): the client secret lives only in `GOOGLE_CLIENT_SECRET` on the server — never in frontend code, Redux, or logs — and no Google token is persisted: the code exchange happens server-side, the ID token is validated (signature against the discovered JWKS, issuer, audience, expiry, nonce) and then discarded; only the `googleId` string reaches the database. Every start stores a single-use session transaction (`state`, `nonce`, S256 PKCE challenge, purpose, optional user id) with a 10-minute TTL that is consumed even on failed callbacks, so callbacks cannot be replayed; rate limits are 10/15 minutes per IP on both starts and 30/15 minutes on the callback. Identity rules: `email_verified` must be the boolean `true` (strict — missing/malformed is unverified), `googleId` is the primary identity, and an email owned by another account answers `google-conflict` — Google sign-in never auto-merges into a password account (extends ADR-008: Google must not verify password accounts). Linking requires an authenticated `POST` with the CSRF token plus proof of the current password (generic `401`; `409` when already linked), writes only `googleId` through a conditional update that never overwrites an existing identity, and demands the token's verified email exactly match the account's — the same `sub` re-linking is idempotent. The session is established with the same session-ID regeneration and fresh CSRF token as password login. OAuth outcomes leave the server only as fixed codes (`/?auth=` five codes, `?linked=1`); provider error descriptions never reach a URL or a page, and the frontend maps codes to fixed messages (unknown codes render nothing). Configuration is all-or-none environment variables validated at startup (required in production, optional in development where the endpoints are simply not mounted). Known limitations: Google account unlinking is not implemented; the rate limits share ADR-010's per-instance in-memory limitation.

## 3. Authorization
- Authentication means the user is logged in; authorization means they may perform the requested action. Both must be checked where required.
- Enforce workspace, project, and resource access on the backend for every protected request.
- Never rely solely on hidden buttons or frontend route guards.
- Check ownership/membership and role permissions before reading or modifying protected data.
- Prevent insecure direct object reference (IDOR) vulnerabilities by checking access to the requested resource.
- Define and test role permissions explicitly.

## 4. Input validation
- Validate and normalize request data at the backend boundary.
- Use schemas for request validation when selected.
- Validate IDs, strings, enums, dates, pagination, sorting, and file metadata.
- Reject unexpected fields where appropriate.
- Never assume TypeScript types validate incoming HTTP data at runtime.

## 5. Web security
- Configure CORS for known application origins rather than allowing unrestricted origins by default.
- Use appropriate security headers.
- Apply rate limiting to sensitive or abuse-prone endpoints, especially authentication.
- Avoid unsafe HTML rendering and prevent XSS.
- Use safe database query patterns; do not pass untrusted objects directly into MongoDB query operators.
- Handle errors without exposing stack traces, secrets, or internal implementation details to clients.
- Protect against CSRF where the chosen cookie/session architecture requires it.
- Use HTTPS in deployment.

Implementation status (Phase 3, Milestone 2 — CSRF and CORS): the cookie/session architecture needs explicit CSRF protection because browsers attach the session cookie to cross-site requests automatically. Design: a cryptographically random 32-byte token is stored in the server-side session (`req.session.csrfToken`, generated on the first safe request of each session) and mirrored into a readable, non-HTTP-only cookie named `taskflow.csrf` so frontend JavaScript can echo it back in the `X-CSRF-Token` header. The cookie is transport only and is never trusted by itself: the header is compared against the session-stored value with a timing-safe comparison, run only after token format and length validation. Missing, malformed, or mismatched tokens are rejected with 403 and the standard error shape. Safe methods (GET/HEAD/OPTIONS) never require a token; unsafe methods (POST/PUT/PATCH/DELETE) always do. The token lives and dies with the session (logout destroys both) and must be regenerated together with the session after login. CORS allows exactly one origin — `CLIENT_URL`, validated at startup as an origin-only URL (required in production, defaulting to `http://localhost:5173` in development) — with `Access-Control-Allow-Credentials: true`, explicit methods, explicit `Content-Type`, `X-CSRF-Token` and `X-Requested-With` headers (the last added in Milestone 4.4 for the Google link start's JSON variant), and 204 preflight answers. No wildcard origin is ever emitted, and unapproved origins receive no CORS headers at all (they are not reflected). Limitations: CORS is never used as a CSRF defense (the CSRF middleware enforces tokens regardless of origin); both cookies are `SameSite=Lax`, which remains the first barrier against cross-site sends; the readable CSRF cookie is host-only, so frontend JavaScript can read it only when served from the API's host — cookies ignore ports, so separate localhost dev ports work, but a split-host production arrangement (`app.example.com` + `api.example.com`) would need a deliberate adaptation (parent-domain cookie or a token-bearing GET response) decided at deployment time; production requires HTTPS for `Secure` cookies, and Express `trust proxy` remains unconfigured until a deployment topology is approved.

Implementation status (Phase 3, Milestone 2 — authentication rate limiting): login allows 10 attempts per 15 minutes per client IP; registration allows 10 attempts per hour per client IP — parameters approved in the M2.4 plan, settling the "auth rate limiting" item that `docs/PHASE_0_FINAL_DECISIONS.md` §6 deferred to "Before Phase 3" without deciding. Storage is an in-memory fixed-window counter held inside the limiter middleware: one instance per application (one per process in production), so counters reset on process restart and are not shared between processes — acceptable for the single-instance MVP; a multi-instance deployment would need a shared store. Every attempt counts, successes included, so there is no lockout state that could be reset or cleared; rejected requests answer `429` with a `Retry-After` header (whole seconds left in the window) and the standard error envelope. The limiter runs at route level after the CSRF middleware: requests rejected for a missing token never consume budget, while every request that reaches the handlers — including ones that fail validation — does. Client keying uses Express's `req.ip`, which is the raw socket peer until `trust proxy` is configured; behind a reverse proxy all clients would share one budget, making proxy configuration a deployment prerequisite (the same requirement as secure cookies above). Deliberate non-goals: no per-email or per-account keying (an attacker could deliberately exhaust a victim's quota) and no rate-limiting library dependency (the common default store is also in-memory, so a package would add a dependency without changing the storage model).

## 6. File uploads
- Limit file size and allowed file types.
- Validate content where practical; do not trust filename or MIME type alone.
- Store uploads outside the application server filesystem when appropriate.
- Ensure access to private files follows project/workspace permissions.
- Avoid exposing untrusted files in unsafe contexts.

## 7. AI features
- Keep AI provider credentials on the server.
- Send only the minimum data necessary to the provider.
- Do not send sensitive personal data unless there is a clear need, appropriate user consent, and a suitable policy.
- Treat AI output as untrusted input; validate it before use.
- AI suggestions must not silently perform destructive or permission-sensitive actions.
- Prevent secrets and system prompts from being exposed in client responses or logs.

## 8. Logging and error handling
- Do not log passwords, authentication tokens, secrets, or sensitive payloads.
- Use structured, useful logs without unnecessary personal data.
- Provide safe client-facing errors and detailed internal diagnostics only in appropriate development/logging environments.

## 9. Security verification
Security-relevant features must include tests for unauthorized access, invalid input, and cross-workspace/resource access where applicable. Before deployment, review dependencies, configuration, secrets, authentication, authorization, and error handling.
