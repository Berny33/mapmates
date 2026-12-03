# MapMates: Security Plan

## 1. Principles

- Every protected endpoint authenticates the user and authorizes the action on the server.
- Every input is validated on the server, whatever the frontend does.
- Every database query is parameterized.
- Secrets live in environment variables and never in the repository.
- Business rules are referenced by id (BR-xx) in `docs/01-requirements.md`.

## 2. Authentication

| Control | Decision |
| --- | --- |
| Password storage | bcrypt, cost factor 12; the hash is never returned by any endpoint |
| Session | `express-session` stored in PostgreSQL; cookie with `httpOnly`, `SameSite=Lax` and `Secure` in production |
| Logout | Destroys the session on the server (later requests receive 401) |
| Login errors | One generic message for wrong email or wrong password |
| Brute force | Rate limit on login and registration (429) |
| CSRF | The session cookie uses `SameSite=Lax`; no separate CSRF token or `Origin` validation is currently configured |

## 3. Role-based access

Roles are per trip (BR-01): `organizer` and `member`. A user who is not in the trip has no role in it.

| Endpoint or action | Who can do it | If not allowed |
| --- | --- | --- |
| Register, log in | Visitor | n/a |
| `POST /api/trips`, `GET /api/trips` | Authenticated user | 401 |
| `GET /api/trips/:tripId/proposals`, `GET /api/trips/:tripId/itinerary` | Member of the trip | 401, 403, 404 |
| `POST /api/invitations/:token/join` | Authenticated user with a valid link | 400, 401, 404; 409 if the trip is full |
| `GET /api/invitations/:token` | Authenticated user with a valid link | 400, 401, 404 |
| `DELETE /api/trips/:tripId/membership` | Member of the trip who is not the organizer | 401, 403, 404 |
| `POST /api/trips/:tripId/proposals`, `POST /api/trips/:tripId/proposals/:proposalId/vote` | Member of the trip | 401, 403, 404; 409 if voting is closed |
| `GET /api/places/search` | Authenticated user | 401 |
| `DELETE /api/trips/:tripId/proposals/:proposalId` | Proposal author while it is `open`; organizer at any time | 401, 403, 404, 409 |
| `PATCH /api/trips/:tripId`, `DELETE /api/trips/:tripId` | Organizer | 401, 403, 404 |
| `GET/POST/DELETE /api/trips/:tripId/invitation` | Organizer of a collaborative trip | 401, 403, 404; 409 for solo trips |
| `POST /api/trips/:tripId/proposals/:proposalId/close`, `POST /api/trips/:tripId/proposals/:proposalId/resolve` | Organizer | 401, 403, 404, 409 |

The user id, the author and the role always come from the session, never from the request body.
FR-20 is planned; no itinerary export endpoint is currently available. When
implemented, exporting will require membership in the trip.

## 4. Input validation

All fields are validated on the server and invalid input answers 400.

| Field | Rule |
| --- | --- |
| Any id in a path | Valid UUID |
| Invitation token | Fixed-length base64url string (32 random bytes); only its SHA-256 hash is stored |
| `name` (user) | 1 to 60 characters |
| `email` | Valid format, at most 254 characters, stored in lowercase |
| `password` | At least 8 characters and at most 72 UTF-8 bytes (bcrypt limit) |
| Trip `name`, `destination` | 1 to 100 characters |
| Trip `start_date`, `end_date` | Valid dates; end not before start |
| Trip `type` | `solo` or `collaborative`; cannot be changed after creation (BR-13) |
| Place `place_name` | 1 to 200 characters |
| `lat`, `lon` | Numbers within -90 to 90 and -180 to 180 |
| `category` | One of `food`, `sightseeing`, `culture`, `nature`, `nightlife`, `shopping`, `transport`, `other` |
| Proposal `day` | Valid date within the trip dates (BR-06) |
| `start_time`, `end_time` | `HH:MM`; end later than start, same day (BR-09) |
| `note` | At most 280 characters (BR-14) |
| Voting duration | From 1 hour to 3 days (BR-15) |
| Vote `value` | `for` or `against` |
| Search term `q` | 2 to 100 characters |

Place searches are sent only by the backend to Nominatim with the configured
identifying `GEOCODING_USER_AGENT`. The adapter enforces a one-second interval
between upstream requests and does not log the search term.

Output handling: user text (names, notes, place names) is inserted into pages
with `textContent`, never `innerHTML`. The planned iCalendar export is not
implemented yet; its text fields must be escaped according to the iCalendar
format when FR-20 is implemented.

## 5. Response security headers

Helmet applies its default Content Security Policy with these application
directives:

| Directive | Allowed sources |
| --- | --- |
| `script-src` | `'self'` |
| `style-src` | `'self'` |
| `img-src` | `'self'`, `https://tile.openstreetmap.org` |

Leaflet JavaScript and CSS are served from this application's origin. Inline
scripts and scripts from other origins are not allowed. The map loads tiles
from OpenStreetMap.

The `Referrer-Policy` is `strict-origin-when-cross-origin`. Cross-origin
requests send only the site's origin, not the page path or query string.

## 6. Secrets protection

- Secrets (database URL, session secret, geocoding contact) are read from environment variables.
- `.env` is listed in `.gitignore`; `.env.example` contains only placeholders.
- CI secrets are stored as GitHub Actions secrets, never in the workflow files.
- Documentation and configuration files do not include real credentials.
- If a secret is ever committed, it is rotated immediately; removing it from the history is not enough.
- Logs never contain passwords, session ids or invitation tokens.
- Invitation tokens are returned only when generated; database records contain only their SHA-256 hashes.
- CI currently runs lint, typecheck, build and coverage tests on pull requests
  and pushes to `develop` and `main`. It does not currently run `npm audit` or a
  dedicated secret scanner.

## 7. Critical failures from the project rules

| Critical failure | How it is prevented |
| --- | --- |
| Exposed credentials | Section 5; scan of the repository before each review |
| Protected resource without authentication | `requireAuth` on every protected route; tests ST-03 |
| Access to another user's data | Membership and role checks on every trip route; tests ST-04 to ST-08 |
| Exploitable SQL injection | Parameterized queries only; test ST-12 |

## 8. Security test cases

| ID | Test case | Expected result |
| --- | --- | --- |
| ST-01 | Register with an email that already exists | 409, no account created |
| ST-02 | Log in with a wrong password and with an unknown email | 401, same message in both cases |
| ST-03 | Call a protected endpoint without a session | 401 |
| ST-04 | A user who is not a member reads a trip's proposals or itinerary | 403 |
| ST-05 | A member tries to edit or delete a trip | 403 |
| ST-06 | A member tries to close voting or resolve a tie | 403 |
| ST-07 | A member removes a proposal written by another member | 403 |
| ST-08 | A member tries to generate or revoke the invitation link | 403 |
| ST-09 | A path id that is not a UUID | 400 |
| ST-10 | Join with an expired, a revoked and a nonexistent token | 404, identical response |
| ST-11 | Join a trip that reached its member limit | 409 |
| ST-12 | SQL injection strings in text fields and query parameters | No data leak or change; value stored or rejected as plain text |
| ST-13 | A note with an HTML or script payload | Shown as text, not executed |
| ST-14 | A note of 281 characters | 400 |
| ST-15 | A voting duration of 30 minutes and of 4 days | 400 |
| ST-16 | End time not later than start time; day outside the trip dates | 400 |
| ST-17 | A proposal that overlaps an approved activity | 409 |
| ST-18 | Vote after the deadline or on a closed proposal | 409 |
| ST-19 | Try to change the trip type | 400 |
| ST-20 | Any response of register, login or user endpoints | Contains no password or hash |
| ST-21 | More login attempts than the limit allows | 429 |
| ST-22 | Search tracked files and Git history for secrets; exclude local `.env` files | Nothing found |
| ST-23 | Join with a malformed invitation token | 400; unauthenticated requests receive 401 first |
| ST-24 | Search again before the Nominatim interval elapses or receive upstream 429 | 429 |
| ST-25 | Nominatim is unavailable or returns an invalid response | 502 |