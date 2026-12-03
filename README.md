# MapMates
[![CI](https://github.com/Berny33/mapmates/actions/workflows/ci.yml/badge.svg)](https://github.com/Berny33/mapmates/actions/workflows/ci.yml)

Web platform to plan trips together or alone: propose places and activities, vote on them and see the resulting itinerary day by day on an interactive map.

Course project for Web Systems Programming (Universidad Autonoma de Aguascalientes).

## Status

| Sprint | Scope | State |
| --- | --- | --- |
| 1 | Planning: requirements, use cases, ER model, user stories, architecture, security plan, GitHub setup | Done |
| 2 | US-01 Register, US-02 Log in and out, US-03 Create trip, US-04 List my trips | Done |
| 3 | Invitation links, place search, proposals, voting, itinerary map, Render deployment and GitHub Actions CI | Implemented; automated E2E tests remain planned |
| 4 | US-07 Leave trip, US-13 Edit or delete trip, US-14 Remove proposal, vote withdrawal and US-15 iCalendar export | Implemented; release to `main` remains pending |

## Stack

- Backend: Node.js 24, Express 5, TypeScript (ESM)
- Database: PostgreSQL (`pg` driver, parameterized queries)
- Sessions: `express-session` stored in PostgreSQL
- Validation: Zod
- Tests: Vitest and Supertest
- Frontend: HTML, CSS, JavaScript and Leaflet.js
- External API: Nominatim (OpenStreetMap)

## Prerequisites

- Node.js 24.x (npm is included)
- PostgreSQL 16, with the `psql` command available in the terminal
- Git

Check them with:

```powershell
node --version
npm --version
psql --version
git --version
```

## Getting started

### 1. Clone and install

```powershell
git clone https://github.com/Berny33/mapmates.git
cd mapmates
npm ci
```

`npm ci` installs exactly the versions recorded in `package-lock.json`.

### 2. Create the databases

Open `psql` as the PostgreSQL superuser:

```powershell
psql -U postgres
```

and run, replacing the password:

```sql
CREATE ROLE mapmates_app WITH LOGIN PASSWORD '<choose-a-password>';
CREATE DATABASE mapmates OWNER mapmates_app;
CREATE DATABASE mapmates_test OWNER mapmates_app;
```

Choose a strong, unique password. If it contains characters reserved in URLs,
percent-encode them in the database connection URL. Type `\q` to leave `psql`.

The application uses `mapmates`; the tests use `mapmates_test`, which they empty before every test.

### 3. Configure the environment

```powershell
Copy-Item .env.example .env
```

(On Linux or macOS: `cp .env.example .env`.) Then edit `.env`:

| Variable | Purpose |
| --- | --- |
| `PORT` | HTTP port (default 3000) |
| `NODE_ENV` | `development`, `test` or `production` |
| `DATABASE_URL` | Connection URL of the `mapmates` database |
| `TEST_DATABASE_URL` | Connection URL of the `mapmates_test` database. Its name must end with `_test` |
| `SESSION_SECRET` | Long random value that signs the session cookie |
| `BCRYPT_ROUNDS` | Password hashing cost (optional, default 12) |
| `AUTH_RATE_LIMIT` | Login and registration attempts per 15 minutes (optional, default 10) |
| `GEOCODING_USER_AGENT` | Identifying User-Agent sent to Nominatim, including an application contact |
| `DATABASE_SSL` | Enable TLS for PostgreSQL (optional; set to `true` on Render) |
| `TRUST_PROXY` | Number of trusted proxy hops (set to `1` on Render) |

Connection URLs look like `postgres://mapmates_app:<url-encoded-password>@localhost:5432/mapmates`.

Generate a value for `SESSION_SECRET`:

```powershell
node --input-type=module -e "import { randomBytes } from 'node:crypto'; console.log(randomBytes(32).toString('hex'))"
```

`.env` is ignored by Git. Never commit it, and never put real values in `.env.example`.

### 4. Apply the migrations

```powershell
npm run migrate
```

The migration runner applies pending files in order. The current migrations are:

1. `001_initial_schema.sql` - users, trips, memberships and sessions.
2. `002_invitations.sql` - trip invitation links.
3. `003_proposals.sql` - activity proposals.
4. `004_proposal_votes.sql` - proposal votes.

### 5. Run the application

```powershell
npm run dev
```

Open `http://localhost:3000/api/health`: it answers `{"status":"ok"}`.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the server with automatic reload |
| `npm run migrate` | Applies the pending database migrations |
| `npm test` | Runs the integration tests |
| `npm run test:coverage` | Runs the tests and prints the coverage report (minimum 80%) |
| `npm run typecheck` | Checks the TypeScript types |
| `npm run lint` | Runs ESLint |
| `npm run format` | Formats the code with Prettier |
| `npm run build` | Compiles the server to `backend/dist/` |
| `npm start` | Starts the compiled server from `backend/dist/server.js` |

## Deployment

Render deployment steps, environment variables, health checks and free-plan
limitations are documented in [docs/deployment.md](docs/deployment.md).

Public deployment URL: [MapMates on Render](https://mapmates-cxkq.onrender.com/).

## Tests

The integration tests run against a real PostgreSQL database, not mocks, so database rules (keys, constraints, transactions) are tested too. Run commands from the repository root.

1. Create the `mapmates_test` database and set `TEST_DATABASE_URL` in `.env` (steps 2 and 3).
2. Run:

```powershell
npm test
npm run test:coverage
```

Safety guard: before any test starts, the test scripts stop with an error unless the database name in `TEST_DATABASE_URL` ends with `_test`. The test database is migrated automatically and emptied before every test.

Each endpoint is tested for the successful flow, invalid input and access restrictions. The tests are named after the user stories and the security test cases (`ST-xx`) of the security plan.

GitHub Actions runs lint, typecheck, build and the coverage test suite for pull requests and pushes to `develop` and `main`. The latest test counts and coverage are available from the run; CI uploads the coverage report as an artifact.

## API

| Method and path | Auth | Description | Success |
| --- | --- | --- | --- |
| `GET /api/health` | No | Health check | 200 |
| `POST /api/auth/register` | No | Create an account | 201 |
| `POST /api/auth/login` | No | Log in and start a session | 200 |
| `POST /api/auth/logout` | Yes | Destroy the session | 204 |
| `GET /api/auth/me` | Yes | Current user | 200 |
| `GET /api/places/search?q={term}` | Yes | Search places through Nominatim | 200 |
| `GET /api/invitations/:token` | Yes | Preview a trip invitation | 200 |
| `POST /api/invitations/:token/join` | Yes | Join a trip with an invitation | 200 |
| `POST /api/trips` | Yes | Create a solo or collaborative trip; the creator becomes its organizer | 201 |
| `GET /api/trips` | Yes | List the trips of the user with their role | 200 |
| `PATCH /api/trips/:tripId` | Yes | Update trip details (organizer only) | 200 |
| `DELETE /api/trips/:tripId` | Yes | Delete a trip (organizer only) | 204 |
| `DELETE /api/trips/:tripId/membership` | Yes | Leave a trip (member only) | 204 |
| `GET /api/trips/:tripId/invitation` | Yes | Read invitation status (organizer only) | 200 |
| `POST /api/trips/:tripId/invitation` | Yes | Generate an invitation (organizer only) | 201 |
| `DELETE /api/trips/:tripId/invitation` | Yes | Revoke an invitation (organizer only) | 204 |
| `GET /api/trips/:tripId/proposals` | Yes | List proposals and vote counts | 200 |
| `POST /api/trips/:tripId/proposals` | Yes | Create a proposal | 201 |
| `DELETE /api/trips/:tripId/proposals/:proposalId` | Yes | Remove a proposal (author or organizer) | 204 |
| `POST /api/trips/:tripId/proposals/:proposalId/vote` | Yes | Cast, change or withdraw a vote | 200 |
| `POST /api/trips/:tripId/proposals/:proposalId/close` | Yes | Close voting early (organizer only) | 200 |
| `POST /api/trips/:tripId/proposals/:proposalId/resolve` | Yes | Resolve a tie (organizer only) | 200 |
| `GET /api/trips/:tripId/itinerary` | Yes | List approved itinerary activities | 200 |
| `GET /api/trips/:tripId/itinerary.ics` | Yes | Download approved itinerary as an iCalendar file | 200 |

Errors use one format:
`{ "error": { "code": "...", "message": "...", "details": [{ "field": "...", "message": "..." }] } }`.
Validation errors include the `details` array.

Quick manual check (PowerShell, with the server running):

```powershell
$testPassword = Read-Host "Choose a temporary password for this local test"
$registerBody = @{ name = "Ana"; email = "ana@example.com"; password = $testPassword } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri http://localhost:3000/api/auth/register -ContentType 'application/json' -Body $registerBody

$loginBody = @{ email = "ana@example.com"; password = $testPassword } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri http://localhost:3000/api/auth/login -ContentType 'application/json' -Body $loginBody -SessionVariable s

$tripBody = @{ name = "Paris"; destination = "Paris, France"; startDate = "2026-12-01"; endDate = "2026-12-05"; type = "collaborative" } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri http://localhost:3000/api/trips -ContentType 'application/json' -Body $tripBody -WebSession $s

Invoke-RestMethod -Uri http://localhost:3000/api/trips -WebSession $s
```

The Thunder Client extension for VS Code works too; it keeps cookies between requests.

## Security controls in place

- Passwords hashed with bcrypt (cost 12); the hash is never returned by any endpoint.
- Server-side sessions stored in PostgreSQL; cookie `httpOnly` and `SameSite=Lax`, `Secure` in production. Logging out destroys the session on the server.
- Wrong password and unknown email give the same error, and take a similar time.
- All input is validated with Zod; fields that are not part of a schema are discarded.
- Parameterized SQL queries only.
- Every trip route requires a session; the user and the role always come from the session, never from the request body.
- Helmet sets a Content Security Policy that serves scripts and styles from this origin and permits map tiles from `https://tile.openstreetmap.org`. The Referrer-Policy is `strict-origin-when-cross-origin`.
- A 10 KB body limit and a rate limit on login and registration.
- Secrets live in environment variables; `.env` is ignored by Git.

## Project structure

```
backend/
|-- db/                           migration runner and numbered SQL migrations
|-- src/
|   |-- routes/                   one file per resource
|   |-- middlewares/              auth, validation, rate limit and errors
|   |-- controllers/              HTTP layer
|   |-- services/                 business rules and SQL queries
|   |-- models/                   domain types and interfaces
|   |-- validators/               Zod schemas
|   |-- config/, utils/           database/session setup and helpers
|-- tests/                        setup, helpers and integration tests
frontend/                         static HTML, CSS and JavaScript
docs/                             project documentation
.github/workflows/                CI workflow
```

## Documentation

| Document | Content |
| --- | --- |
| [Requirements](docs/01-requirements.md) | Functional and non-functional requirements, business rules |
| [Use cases](docs/02-use-cases.md) | Actors, diagram, traceability, detailed use cases, proposal statuses |
| [Data model](docs/03-er-model.md) | ER diagram, tables and constraints |
| [Architecture](docs/04-architecture.md) | Structure, layers, routes, controllers, models and middlewares |
| [Security plan](docs/05-security.md) | Validations, role-based access, secrets and security tests |
| [Deployment](docs/deployment.md) | Render setup, environment variables, health checks and free-plan limits |

## Workflow

- Gitflow: `main` (stable), `develop` (integration) and `feature/*` for each story or task.
- Every change enters through a pull request linked to an issue; release changes move from `develop` to `main`.
- Planning lives in GitHub: one milestone per sprint, issues for user stories and tasks, and a project board.