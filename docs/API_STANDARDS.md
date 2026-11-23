# TaskFlow API Standards

The initial backend API will use REST over HTTP. Detailed endpoint definitions will be created alongside each feature; this document establishes conventions.


## 1. General conventions
- Use a consistent API prefix (proposed: `/api/v1`; confirm during setup).
- Use HTTP methods according to their intended semantics.
- Use resource-oriented routes and clear naming.
- Keep request and response contracts explicit.
- Validate inputs on the server.
- Require authentication and authorization for protected routes.
- Do not expose internal model details unnecessarily.

## 2. HTTP methods
- `GET`: retrieve data
- `POST`: create resources or perform explicitly defined actions
- `PATCH`: partial updates
- `PUT`: full replacement only when semantics are appropriate
- `DELETE`: delete resources, with behavior defined for the feature

## 3. Response consistency
Choose a consistent success and error response format during backend setup and document it. Responses should avoid exposing secrets or internal stack traces. Do not create unnecessary wrappers or return redundant fields.

## 4. Error handling
- Use appropriate HTTP status codes.
- Distinguish validation, authentication, authorization, not-found, conflict, and server errors.
- Provide safe, actionable client messages.
- Keep internal diagnostic information out of production responses.
- Use centralized error handling rather than duplicating ad hoc error responses.

## 5. Validation and typing
- Runtime-validate incoming data.
- TypeScript types/interfaces improve development but do not replace runtime validation.
- Validate route parameters, query parameters, body data, dates, pagination, sorting, and IDs.

## 6. Pagination, filtering, and sorting
Where collections can grow, use a documented pagination approach. Validate page/limit or cursor values and cap maximum page size. Allow only approved sort fields and directions; do not interpolate untrusted query values into database queries.

## 7. Authorization
Every protected resource endpoint must verify that the current user can access the resource and perform the requested action. Resource IDs must never be treated as proof of permission.

## 8. Documentation and tests
Each API feature should document:
- Endpoint and method
- Authentication requirement
- Authorization rule
- Request schema
- Success response
- Possible errors
- Test cases

Use an API testing tool during development. An API documentation standard/tool may be selected later if useful.
