# TaskFlow API Standards

The initial backend API will use REST over HTTP. Detailed endpoint definitions will be created alongside each feature; this document establishes conventions.


## 1. General conventions
- Use a consistent API prefix: `/api/v1` (confirmed during backend setup; every endpoint lives under it).
- Use HTTP methods according to their intended semantics.
- Use resource-oriented routes and clear naming.
- Keep request and response contracts explicit.
- Validate inputs on the server.
- Require authentication and authorization for protected routes.
- Do not expose internal model details unnecessarily.
- Log each completed request (method, path, status code, duration). Never log request bodies, authorization headers, cookies, or query strings.

## 2. HTTP methods
- `GET`: retrieve data
- `POST`: create resources or perform explicitly defined actions
- `PATCH`: partial updates
- `PUT`: full replacement only when semantics are appropriate
- `DELETE`: delete resources, with behavior defined for the feature

## 3. Response consistency
Success responses return the JSON resource (or collection) directly, without an extra wrapper. Error responses use one consistent shape:

```json
{ "error": { "message": "Human-readable, safe message" } }
```

- Error messages must be safe for clients: no stack traces, secrets, connection details, or internal implementation details.
- Additional fields (for example, per-field validation details) may be added under `error` later without changing the top-level shape.
- The health endpoint (section 5) reports readiness with its own documented shape.

## 4. Error handling
- Use appropriate HTTP status codes.
- Distinguish validation, authentication, authorization, not-found, conflict, and server errors.
- Provide safe, actionable client messages.
- Keep internal diagnostic information out of production responses.
- Use centralized error handling rather than duplicating ad hoc error responses.

Status code conventions:
- `200` — request succeeded
- `201` — resource created
- `400` — invalid request (malformed JSON or invalid input)
- `401` — authentication required or credentials invalid
- `403` — not allowed (authorization denied, or a missing/invalid CSRF token)
- `404` — resource not found
- `409` — conflict (for example, duplicate data)
- `413` — request body too large
- `429` — rate limit exceeded (too many requests; see §11–§13)
- `500` — unexpected server error (details hidden in production responses)
- `503` — required dependency unavailable (used by the health endpoint, and by the XHR Google link start when OIDC discovery fails — §12)

## 5. Health endpoint

`GET /api/v1/health` reports application and database health. It requires no authentication.

- `200` when the application is serving requests and the database connection is healthy.
- `503 Service Unavailable` when the database connection is not healthy.
- The response never includes the connection string, host, credentials, or stack traces.

Healthy response (`200`):

```json
{ "status": "ok", "uptime": 42.15, "timestamp": "2026-11-28T12:00:00.000Z", "database": { "status": "connected" } }
```

Database unavailable response (`503`):

```json
{ "status": "unavailable", "uptime": 55.8, "timestamp": "2026-11-28T12:00:13.650Z", "database": { "status": "disconnected" } }
```

## 6. Validation and typing
- Runtime-validate incoming data.
- TypeScript types/interfaces improve development but do not replace runtime validation.
- Validate route parameters, query parameters, body data, dates, pagination, sorting, and IDs.

## 7. Pagination, filtering, and sorting
Where collections can grow, use a documented pagination approach. Validate page/limit or cursor values and cap maximum page size. Allow only approved sort fields and directions; do not interpolate untrusted query values into database queries.

## 8. Authorization
Every protected resource endpoint must verify that the current user can access the resource and perform the requested action. Resource IDs must never be treated as proof of permission.

## 9. Documentation and tests
Each API feature should document:
- Endpoint and method
- Authentication requirement
- Authorization rule
- Request schema
- Success response
- Possible errors
- Test cases

Use an API testing tool during development. An API documentation standard/tool may be selected later if useful.

## 10. Cross-origin and CSRF rules
- CORS allows exactly one origin: `CLIENT_URL` (validated at startup; origin only, no wildcard, no reflection of other origins). Credentialed requests are enabled for that origin; allowed methods are `GET, HEAD, POST, PUT, PATCH, DELETE` and allowed request headers are `Content-Type`, `X-CSRF-Token`, and `X-Requested-With` (the marker that selects the Google link start's JSON response — §12). Preflight `OPTIONS` requests are answered with `204` by middleware before routing. Full policy: `docs/ARCHITECTURE.md` §12.
- Every unsafe request (`POST`, `PUT`, `PATCH`, `DELETE`) must carry the `X-CSRF-Token` header whose value equals the token stored in the current server-side session. Clients obtain the token from the readable `taskflow.csrf` cookie that safe responses set. Rejections use `403` with the standard error shape: `{ "error": { "message": "CSRF token missing or invalid" } }`.
- Safe requests (`GET`, `HEAD`, `OPTIONS`) never require a token; they may receive one.
- CORS is not a CSRF defense: token validation runs for every unsafe request regardless of the request's origin.

## 11. Authentication endpoints

The four password endpoints below live under `/api/v1/auth` and follow the envelope and status-code rules above (Google OAuth endpoints: §12). Authentication state exists only in the server-side session (`docs/SECURITY.md` §2) — request bodies never carry identity, and unknown input fields are stripped by validation.

| Method | Path | Success | Failures |
|---|---|---|---|
| `POST` | `/api/v1/auth/register` | `201` SafeUser + fresh session cookies (auto-login) | `400` (with `details`), `403`, `409`, `429` |
| `POST` | `/api/v1/auth/login` | `200` SafeUser + regenerated session cookies | `400` (with `details`), `401`, `403`, `429` |
| `POST` | `/api/v1/auth/logout` | `204` (no body) + both cookies expired | `403` |
| `GET` | `/api/v1/auth/me` | `200` SafeUser | `401` |

Rules:
- Registration and login regenerate the session ID and issue a fresh CSRF token before responding (session-fixation defense); logout destroys the session. Every unsafe request still requires `X-CSRF-Token` per §10.
- Validation failures answer `400` with field-level details inside the standard error object: `{ "error": { "message": "Invalid request", "details": [{ "path": "password", "message": "..." }] } }`.
- Every failed login answers the identical body: `{ "error": { "message": "Invalid email or password" } }` — unknown email, wrong password, and passwordless accounts are indistinguishable.
- Rate limits (per client IP; all attempts counted, successes included): login 10 per 15 minutes, registration 10 per hour. Exceeding either answers `429` with `Retry-After` and `{ "error": { "message": "Too many requests. Please try again later." } }`.
- `GET /me` resolves the user from the session only; a session whose account was deleted is destroyed and returns `401`.

## 12. Google OAuth endpoints (Milestone 4)

Three endpoints live under `/api/v1/auth` next to §11 and are mounted **only when `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_REDIRECT_URI` are all configured** (ADR-012 decision 2). Without them — development only, because production refuses to start — every path below answers the standard `404`. They follow the envelope, status-code, logging and validation rules above; authentication state is the same server-side session as §11, and request bodies never carry identity.

| Method | Path | Success | Failures |
|---|---|---|---|
| `GET` | `/api/v1/auth/google` | `302` to Google's authorization endpoint (scope `openid email profile`, `state`, `nonce`, S256 PKCE) | `302` to `/?auth=google-failed` (discovery failure), `429` |
| `GET` | `/api/v1/auth/google/callback` | `302` to `${CLIENT_URL}/` (sign-in) or `${CLIENT_URL}/?linked=1` (link) | `302` to `${CLIENT_URL}/?auth=<one of the five fixed codes below>`, `429`, `500` |
| `POST` | `/api/v1/auth/google/link` | `302` to Google (browser) or `200` `{ "authorizationUrl": "…" }` (XHR marker) | `400` (with `details`), `401`, `403`, `409`, `429`, `503` (XHR marker only) |

Every redirect landing is a fixed frontend URL under `CLIENT_URL`: provider error descriptions, callback parameters, authorization codes, tokens and claims never appear in a `Location` header or a response body, and the five codes below are the only `?auth=` values that exist.

**Sign-in flow**
1. `GET /google` — no authentication and no CSRF token (`GET` is safe). After the rate limit it performs OIDC discovery (cached per application instance; a failed discovery clears the cache so the next attempt retries), stores a single-use session transaction `{ state, nonce, codeChallenge, purpose: 'sign-in', createdAt }` with a 10-minute TTL, and answers `302` to Google's authorization endpoint. The client secret never appears in the URL.
2. `GET /google/callback` — Google returns with `code` + `state`, or `error` + `state`. After the rate limit the callback requires the session's matching `state`; once it matches, the transaction is consumed **before any outcome is processed** (success, cancellation, exchange failure and replayed callbacks all find it gone), while a state mismatch deliberately leaves it in place for the legitimate late callback. Then run in order: purpose resolution, code exchange (PKCE verifier against the exact configured redirect URI), ID-token validation (signature against the discovered JWKS, issuer, audience, expiry, nonce, issued-at bounds), and identity rules — each handled failure answers one fixed code below. `error=access_denied` maps to `google-cancelled`; any other provider `error` maps to `google-failed` — only the protocol code is read, never `error_description`.
3. On sign-in success the session ID is regenerated and a fresh CSRF token issued (the same fixation defense as §11) before the `302` to `${CLIENT_URL}/`. Identity: `googleId` is primary; a never-seen identity needs a strictly `email_verified === true` email not owned by another account (otherwise `google-conflict` — Google sign-in never auto-merges into an existing account); otherwise a `provider: 'google'` account is created without a password.

**Account-linking flow**
1. `POST /google/link` — **authentication:** a live session is required; a missing session, or one whose account was deleted, answers `401` `{ "error": { "message": "Authentication required" } }`. **CSRF:** `X-CSRF-Token` per §10 (`403` otherwise); CSRF validation runs app-wide before routing, so a token-rejected request never reaches the route's rate limit.
2. **Request body (JSON):** `{ "password": "<current password>" }` — the only accepted field, with the same 8–128-character bounds as login; unknown fields (for example an injected `userId` or `email`) are stripped by validation, and validation failures answer `400` with `details` (§11). The password is verified against the account's own stored credentials and is never logged or stored.
3. **Gate order (identical for both response modes):** rate limit → authentication → body validation → account exists (`401` when deleted) → already linked (`409` `{ "error": { "message": "Account already linked" } }`) → password proof (`401` `{ "error": { "message": "Invalid password" } }`, one fixed body). Only after all gates does the response mode branch:
   - **No marker** (browser navigation or plain form): `302` to Google, exactly like sign-in.
   - **`X-Requested-With: XMLHttpRequest`:** `200` with `{ "authorizationUrl": "<Google authorization URL>" }` — a `fetch` cannot read a redirect's `Location` (it surfaces as an opaque redirect), so the SPA receives the URL and performs the real full-page navigation itself. If discovery fails in this mode the answer is `503` `{ "error": { "message": "Google sign-in is temporarily unavailable. Please try again later." } }` instead of the `?auth=google-failed` redirect a fetch would follow into the SPA's HTML.
4. The stored transaction carries `purpose: 'link'` bound to the session's user id; at the callback that binding must still match the current session (`google-invalid` otherwise), and only `googleId` is written — a conditional update that never overwrites an existing identity, only when the token's verified email exactly matches the account's (re-linking the same `sub` is idempotent). Success answers `302` to `${CLIENT_URL}/?linked=1`; no session regeneration happens (linking never alters privilege).

**Fixed `?auth=` codes** — the complete set; the frontend maps each to one fixed message and ignores unknown values:

| Code | Meaning |
|---|---|
| `google-invalid` | Missing, mismatched, or replayed `state`; malformed callback; invalid token or claims |
| `google-cancelled` | The user denied consent (`error=access_denied`) |
| `google-failed` | Discovery, token exchange, or provider-side failure; unusable profile |
| `google-conflict` | The Google email belongs to a different account, or does not match the account being linked (no auto-merge) |
| `google-unverified` | The Google email is not strictly verified (`email_verified !== true`) |

Rules:
- Rate limits (per client IP; all attempts counted, successes included; `429` with `Retry-After` and the standard body): sign-in start and link start 10 per 15 minutes each in **separate** counters; callback 30 per 15 minutes. Same in-memory, per-instance limitation as §11.
- Logging follows §1: the request logger records method, path (never the query string), status and duration, and OAuth failures log only an error's static name, code and message — never tokens, claims, callback parameters, or provider descriptions.
- The client secret stays in `GOOGLE_CLIENT_SECRET` on the server and never reaches a URL or response; no Google token is stored anywhere — only the `googleId` string reaches the database (`docs/DATABASE.md`).
- Tests: `server/tests/auth/google.routes.test.ts` (start, callback, link, XHR variant), `auth/oidc.test.ts`, `auth/oauth.transaction.test.ts`, `config/config.google.test.ts` — all offline against an injected-fetch fixture; no test contacts live Google.

## 13. Workspace endpoints (Phase 5, Milestone 5.1)

Five endpoints live under `/api/v1/workspaces` and follow the envelope, status-code, logging, validation and CSRF rules above (§3, §4, §6, §10). Authentication is the same server-side session as §11 — request bodies never carry identity or ownership.

| Method | Path | Success | Failures |
|---|---|---|---|
| `POST` | `/api/v1/workspaces` | `201` WorkspaceSummary with `role: "owner"` (the owner membership is created with the workspace) | `400` (with `details`), `401`, `403`, `429` |
| `GET` | `/api/v1/workspaces` | `200` WorkspaceSummary[] — only the caller's workspaces, oldest first, each with the caller's `role` | `401` |
| `GET` | `/api/v1/workspaces/:id` | `200` WorkspaceSummary (with the caller's `role`) | `401`, `404` |
| `PATCH` | `/api/v1/workspaces/:id` | `200` WorkspaceSummary (partial update; `{}` is a valid no-op) | `400` (with `details`), `401`, `403`, `404` |
| `DELETE` | `/api/v1/workspaces/:id` | `204` (no body; workspace and all its memberships removed) | `401`, `403`, `404` |

A WorkspaceSummary is `{ "_id", "name", "description"?, "role", "createdAt", "updatedAt" }` — `description` is omitted when the workspace has none, and `role` is the requesting user's own role (derived from their membership, never from the request).

Rules:
- **Authorization** (every `/:id` route): `requireWorkspace(minRole)` runs before the handler — `GET` requires `member`, `PATCH` requires `admin`, `DELETE` requires `owner` (approved M5.1 permission matrix: Owner > Admin > Member).
- **Status semantics (approved M5.1 decision 3):** checks run in order — `401` (no session, `{ "error": { "message": "Authentication required" } }`), then `404` for a malformed id, an unknown workspace, or a non-member. All three 404s are byte-identical (`{ "error": { "message": "Workspace not found" } }`), so a non-member cannot learn that a workspace exists. `403` is reserved for members below the required role, with one fixed body: `{ "error": { "message": "You don't have permission to do that" } }`.
- **Validation:** name 2–100 characters without control characters, optional description ≤ 500 characters; failures answer `400` with field-level `details` (§11). Unknown fields — including an injected `ownerId`, `role` or `_id` — are stripped by validation; ownership and role are assigned by the server from the session.
- **Rate limit:** workspace creation 10 per hour per client IP (`429` with `Retry-After` and the standard body; same in-memory, per-instance counters as §11). List/get/update/delete are not rate-limited in M5.1.
- **CSRF** per §10: every unsafe request requires `X-CSRF-Token`, and a token-rejected request never reaches the route's rate limit.
- **Tests:** `server/tests/workspaces/` — model, validation, service and route suites, including cross-workspace 404 equivalence (non-member vs unknown vs malformed), the role-matrix cells for these five endpoints, injection stripping, the creation rate limit, and the delete cascade.
