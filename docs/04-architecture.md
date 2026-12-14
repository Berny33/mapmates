# MapMates: Architecture

## 1. Overview

MapMates is a single-origin web application. Express serves the static frontend (HTML, CSS, JavaScript and Leaflet) and a JSON REST API under `/api`. The API stores data in PostgreSQL. The external geocoding service (Geoapify) is called only from the backend.

```mermaid
flowchart LR
    B["Browser"] --> E["Express: static files and /api"]
    E --> P[("PostgreSQL")]
    E --> N["Geoapify Geocoding API"]
```

## 2. Technology

| Area | Choice |
| --- | --- |
| Frontend | HTML, CSS, JavaScript, Leaflet.js |
| Backend | Node.js 24 with Express 5, TypeScript (ESM) |
| Database | PostgreSQL (`pg` driver, parameterized queries) |
| Authentication | `express-session` with sessions stored in PostgreSQL, httpOnly cookie |
| Passwords | bcrypt (cost factor 12) |
| Validation | Zod schemas |
| HTTP hardening | `helmet`, `express-rate-limit` |
| Tests | Vitest and Supertest (integration) |
| CI/CD | GitHub Actions CI and Render deployment |

The stack is preliminary and can be adjusted during development.

## 3. Project structure

```
mapmates/
|-- docs/                  project documentation
|-- backend/
|   |-- db/migrations/     SQL files that create and change the schema
|   |-- src/
|   |   |-- server.ts      starts the HTTP server
|   |   |-- app.ts         builds the Express app (no listen), used by tests
|   |   |-- config/        environment variables and database pool
|   |   |-- routes/        one file per resource
|   |   |-- middlewares/   auth, membership, validation, errors, rate limits
|   |   |-- controllers/   HTTP layer
|   |   |-- services/      business rules
|   |   |-- adapters/      external services behind interfaces (geocoding)
|   |   |-- models/        database row types
|   |   |-- validators/    Zod schemas
|   |   |-- utils/         AppError, token generator, ics builder
|   |-- tests/
|   |   |-- integration/
|-- frontend/              static frontend served as files
|   |-- css/               shared design tokens, layout and components
|   |-- js/                ES modules for API and page behavior
|   |-- index.html, login.html, register.html, trips.html, create-trip.html, trip.html
|-- .env.example
|-- .gitignore
|-- package.json
|-- tsconfig.json
|-- vitest.config.ts
|-- README.md
```

`app.ts` is separate from `server.ts` so integration tests can load the app without opening a port.

The Geoapify adapter reads `GEOAPIFY_API_KEY` from the server environment,
limits upstream searches to one request per second per server process, and maps
upstream rate limiting to 429 and service failures to 502.

## 4. Layers and responsibilities

| Layer | Responsibility | Must not |
| --- | --- | --- |
| Routes | Map an HTTP method and path to a chain of middlewares and a controller | Contain logic |
| Middlewares | Authentication, trip membership and role checks, input validation, rate limiting, error handling | Access the database for business decisions |
| Controllers | Read the request, call a service, build the HTTP response and status code | Contain SQL or business rules |
| Services | Business rules: overlap check, voting window, status transitions, member limit | Know about `req` or `res` |
| Adapters | Wrap an external service (Geoapify) behind an interface so it can be replaced or faked in tests | Contain business rules |
| Models | SQL queries with parameters; one module per table | Contain business rules |
| Validators | Describe the valid shape of each request | Perform authorization |

Services receive their dependencies (models and adapters) as parameters instead of importing them directly. This keeps the business rules testable and lets tests replace the geocoding adapter with a fake one.

## 5. Request flow

```mermaid
flowchart LR
    C["Client"] --> R["Route"]
    R --> M["Middlewares (auth, membership, validation)"]
    M --> CT["Controller"]
    CT --> S["Service (business rules)"]
    S --> MD["Model (SQL)"]
    MD --> DB[("PostgreSQL")]
    M -. error .-> ER["Error handler"]
    S -. error .-> ER
```

Example, voting on a proposal (`PUT /api/trips/:tripId/proposals/:proposalId/vote`):

1. The route runs `requireAuth` (401 if there is no session).
2. `requireTripMember` checks the user belongs to the trip (403 otherwise).
3. `validate(voteSchema)` checks the UUIDs and that `value` is `for` or `against` (400 otherwise).
4. The controller calls `voteService.castVote`.
5. The service verifies the proposal is `open` and its deadline has not passed (409 otherwise), then applies the vote, replacement or withdrawal (BR-02, BR-03).
6. The model runs the parameterized query and the controller answers 200.

## 6. API overview

| Method and path | Use case |
| --- | --- |
| `POST /api/auth/register` | UC-01 |
| `POST /api/auth/login` | UC-02 |
| `POST /api/auth/logout` | UC-03 |
| `POST /api/trips` | UC-04 |
| `GET /api/trips` | UC-05 |
| `GET /api/trips/:tripId` | UC-10, UC-11 (trip data) |
| `PATCH /api/trips/:tripId` | UC-13 |
| `DELETE /api/trips/:tripId` | UC-13 |
| `GET /api/trips/:tripId/invitation` | UC-14 (invitation status) |
| `POST /api/trips/:tripId/invitation` | UC-14 (generate or regenerate) |
| `DELETE /api/trips/:tripId/invitation` | UC-14 (revoke) |
| `GET /api/invitations/:token` | UC-06 (invitation preview) |
| `POST /api/invitations/:token/join` | UC-06 |
| `DELETE /api/trips/:tripId/members/me` | UC-07 |
| `GET /api/places/search?q=` | UC-08 (place search) |
| `POST /api/trips/:tripId/proposals` | UC-08 |
| `GET /api/trips/:tripId/proposals` | UC-10 |
| `DELETE /api/trips/:tripId/proposals/:proposalId` | UC-16 |
| `PUT /api/trips/:tripId/proposals/:proposalId/vote` | UC-09 |
| `POST /api/trips/:tripId/proposals/:proposalId/close` | UC-15 (early close) |
| `POST /api/trips/:tripId/proposals/:proposalId/resolve` | UC-15 (tie decision) |
| `GET /api/trips/:tripId/itinerary` | UC-11 |
| `GET /api/trips/:tripId/itinerary.ics` | UC-12 |

## 7. Middlewares

| Middleware | Purpose |
| --- | --- |
| `requireAuth` | Rejects requests without a valid session (401) |
| `requireTripMember` | Loads the membership of the user in the trip (403, or 404 if the trip does not exist) |
| `requireOrganizer` | Requires the role `organizer` in the trip (403) |
| `validate(schema)` | Validates params, query and body with Zod (400) |
| `rateLimit` | Limits login, registration and place search (429) |
| `notFound` | Unknown routes (404) |
| `errorHandler` | Converts errors to a JSON response and hides internal details |

## 8. Error handling

Services and middlewares throw an `AppError` with a status code and a code. In
Express 5, a rejected promise returned by an async route or middleware handler
is automatically forwarded to the registered error middleware. The application
registers `errorHandler` after its routes, so controllers do not need a
`try/catch` solely to pass these errors along.

The `errorHandler` preserves `AppError` status codes, codes, messages and
details. Unexpected errors are logged on the server and answered with a generic
500 response:

```json
{ "error": { "code": "VOTING_CLOSED", "message": "Voting is closed for this proposal" } }
```

Stack traces and SQL errors are never sent to the client.

## 9. Frontend

Plain HTML, CSS and JavaScript ES modules in `frontend/` are served by Express under the same origin as the API. `frontend/js/api.js` wraps `fetch` with the `/api` base path; protected pages redirect unauthenticated users to login. Shared CSS variables define the dark palette, single accent color, type scale and responsive layout. The trip workspace loads Leaflet from the application's own server and uses OpenStreetMap tiles for itinerary markers.

## 10. Testing and deployment

- Integration tests (Vitest and Supertest) run against a separate test database and cover success paths, invalid input and access restrictions for each endpoint.
- The coverage threshold is at least 80% for statements, branches, functions and lines.
- GitHub Actions runs lint, typecheck, build and coverage tests on pull requests and pushes to `develop` and `main`; it uploads the coverage report as an artifact.
- Render deploys the web service from `main`; see the deployment guide for its health check and environment configuration.