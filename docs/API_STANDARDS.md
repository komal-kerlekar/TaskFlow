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
- `429` — rate limit exceeded (too many requests; see §11)
- `500` — unexpected server error (details hidden in production responses)
- `503` — required dependency unavailable (used by the health endpoint)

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
- CORS allows exactly one origin: `CLIENT_URL` (validated at startup; origin only, no wildcard, no reflection of other origins). Credentialed requests are enabled for that origin; allowed methods are `GET, HEAD, POST, PUT, PATCH, DELETE` and allowed request headers are `Content-Type` and `X-CSRF-Token`. Preflight `OPTIONS` requests are answered with `204` by middleware before routing. Full policy: `docs/ARCHITECTURE.md` §12.
- Every unsafe request (`POST`, `PUT`, `PATCH`, `DELETE`) must carry the `X-CSRF-Token` header whose value equals the token stored in the current server-side session. Clients obtain the token from the readable `taskflow.csrf` cookie that safe responses set. Rejections use `403` with the standard error shape: `{ "error": { "message": "CSRF token missing or invalid" } }`.
- Safe requests (`GET`, `HEAD`, `OPTIONS`) never require a token; they may receive one.
- CORS is not a CSRF defense: token validation runs for every unsafe request regardless of the request's origin.

## 11. Authentication endpoints

All four endpoints live under `/api/v1/auth` and follow the envelope and status-code rules above. Authentication state exists only in the server-side session (`docs/SECURITY.md` §2) — request bodies never carry identity, and unknown input fields are stripped by validation.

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
