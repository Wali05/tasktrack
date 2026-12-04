# TaskTrack

A task and time-tracking web app. Users sign up, describe tasks in plain language (with an optional AI-suggested title and description), track time on them with a start/stop timer, and see a daily productivity summary and a seven-day chart for their own time zone.

**Live demo:** client: `https://<your-app>.vercel.app` · API: `https://<your-api>.onrender.com/api/health` *(replace once deployed)*

**Demo account** (created by `npm run db:seed`):

| Email | Password |
|---|---|
| `demo@tasktrack.dev` | `tasktrack-demo` |

| Tasks, with a running timer | Summary for the local day |
|---|---|
| ![Task list with a running timer](docs/screenshots/tasks.png) | ![Daily summary and seven-day chart](docs/screenshots/summary.png) |

| Task detail and time entries | Creating a task from plain language | Mobile |
|---|---|---|
| ![Task detail with time entries](docs/screenshots/task-detail.png) | ![Suggested title and description as editable fields](docs/screenshots/new-task-suggestion.png) | ![Summary on a phone](docs/screenshots/mobile-summary.png) |

More screenshots: [sign-in](docs/screenshots/login.png), [switching timers](docs/screenshots/switch-timer.png), [mobile task list](docs/screenshots/mobile-tasks.png).

---

## Features

- **Accounts.** Email and password sign-up and sign-in. Server-side sessions in an httpOnly cookie. Logging out in one tab signs out the others.
- **Tasks.** You type a task in plain language, optionally ask for a suggested title and short description, edit them, and save. Status is Pending, In progress or Completed, with filters. Tasks can be edited in a dialog, have their status changed inline, and be deleted after confirmation.
- **Timer.**
  - One running timer per user, enforced by the database.
  - The server records the start and stop times; the client never sends timestamps.
  - Starting a timer while another is running offers "stop X and start this one".
  - The running timer is restored after a refresh. The live elapsed time stays correct across background tabs and sleep, and when the device clock is wrong.
- **Time entries.** Each task lists its entries. Stopped entries can be edited (end after start, not in the future, at most 24 hours, never overlapping another entry) or deleted.
- **Summary.** Covers today in the browser's time zone: total time, time per task, tasks completed today, and tasks still open. A seven-day bar chart is built from plain divs. Sessions that cross midnight are split between the two days.
- **AI suggestions, with a fallback.** Uses any OpenAI-compatible chat completions API. If the provider is unconfigured, slow, failing or returns anything unexpected, you get a tidied version of your own text, with a note saying the AI wasn't used.

## Stack, and why

| | Choice | Why |
|---|---|---|
| Language | TypeScript (strict) on both sides | One language and shared mental model across client and server. |
| Client | React 19 + Vite + Tailwind CSS 4 | Fast dev server with a proxy, so there is no CORS in development. Utility CSS keeps styling close to components. |
| Client data | TanStack Query + React Router | Server state (caching, refetch on focus, invalidation, retries) without a hand-rolled store. Plain declarative routes. |
| Server | Express 5 | Small and well understood. v5 forwards async errors to the error handler. |
| Validation | Zod 4 | One schema gives runtime validation, field-level error messages and the TypeScript types. |
| Database | PostgreSQL + Prisma 7 | Prisma gives typed queries and migrations. The rules that matter are enforced by Postgres itself: a partial unique index, an exclusion constraint and check constraints. |
| Passwords | bcrypt (cost 12) | Standard, deliberately slow hashing. |
| Tests | Vitest + Supertest against a real Postgres | The important behaviour lives in SQL constraints and transactions, which mocks can't exercise. |

No UI kit, chart library, date library or state-management library is used.

## Architecture

```
tasktrack/
├── client/            React SPA (Vite). Talks to the API only via /api.
│   └── src/
│       ├── api/       TanStack Query hooks per resource, query keys, shared query client
│       ├── components/  UI building blocks, dialogs, timer controls, chart
│       ├── pages/     Tasks, task detail, summary, auth, 404
│       ├── timer/     Start/stop/switch logic shared by every timer control
│       └── lib/       fetch wrapper, types, formatting, server clock offset, cross-tab auth
├── server/            Express API
│   ├── prisma/        schema.prisma and SQL migrations (incl. hand-written constraints)
│   ├── src/
│   │   ├── modules/   auth, tasks, timeLogs, summary, health: routes → controller → service
│   │   ├── repositories/  all database access, always scoped by user id
│   │   ├── middleware/    requireAuth, origin check, rate limits, central error handler
│   │   ├── lib/       errors, validation helpers, time zones, AI client, password, tokens
│   │   ├── config/    environment parsing (Zod)
│   │   └── scripts/seed.ts
│   └── test/          Vitest + Supertest suites
├── render.yaml        Render Blueprint for the API
└── client/vercel.json Vercel config for the client
```

Requests flow **route → controller → service → repository**:
- **Controllers** handle HTTP only: they validate params, query and body with Zod, and shape the response.
- **Services** hold the rules and transactions.
- **Repositories** are the only code that touches Prisma or SQL.

Every error goes through one handler and has the same shape:

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Request validation failed", "fields": { "email": ["Must be a valid email address"] } } }
```

`fields` appears on validation errors. `details` carries extra context: for example, the running timer on a 409 `TIMER_ALREADY_RUNNING`, or the conflicting entry on a 409 `TIME_LOG_OVERLAP`.

In development the client runs on Vite (port 5173) and proxies `/api` to the API (port 4000), so the browser only ever talks to one origin. In production the intended setup is the same idea: Vercel serves the client and rewrites `/api/*` to the API.

## How it works

### Authentication and sessions

- **Sign-in and signup.** Both create a session. A random 256-bit token is set as the `tasktrack_sid` cookie (`HttpOnly`, `SameSite=Lax`, `Path=/`, and `Secure` in production). Only a SHA-256 hash of the token is stored in the `sessions` table.
- **Expiry.** Sessions last `SESSION_TTL_DAYS` (default 7). Expired rows are rejected and removed when presented, and also pruned hourly.
- **Logout.** Deletes the session row and clears the cookie. Login also deletes any session the browser already held.
- **Login failures.** A wrong password and an unknown email return the identical 401 response. An unknown email still costs a bcrypt comparison, so timing doesn't reveal it either.
- **Password length.** Passwords are limited to bcrypt's 72-byte input on both signup and login.
- **Duplicate signup.** Returns 409. This reveals that an account exists; with no email verification, that's an accepted trade-off, and the rate limits below slow down bulk probing.
- **Rate limits:**
  - Login: 20 per IP per 15 minutes, plus 5 *failed* attempts per email per 15 minutes. Malformed requests don't count against an account.
  - Signup: 10 per IP per hour, and 5 per email per hour.
  - AI suggestions: 10 per user per minute.

  Limited requests get a 429 before any bcrypt work. Counters are kept in memory, which suits a single API instance.
- **CSRF.** Defence in depth on top of `SameSite=Lax`: every POST, PUT, PATCH and DELETE must carry an `Origin`, or failing that a `Referer`, from `CLIENT_ORIGINS`. Requests with neither header (curl, server-to-server) are allowed, because browsers always send `Origin` on cross-origin state-changing requests. CORS is restricted to the same list.
- **Headers.** helmet sets the security headers.
- **Client behaviour:**
  - Any 401 marks the user as signed out and protected routes redirect to `/login`.
  - Logout only signs out locally once the server has confirmed it. A failed logout shows a retryable error, because the cookie is still valid.
  - A `BroadcastChannel` propagates sign-out and sign-in to other open tabs.

### Data isolation

- **Scoped queries.** Every task and time-entry query includes the signed-in user's id in its `WHERE` clause. Nothing is fetched first and checked afterwards.
- **404, never 403.** A task or entry that belongs to someone else returns **404**, with a body identical to the one for an id that doesn't exist, so ids can't be probed.
- **Same-owner entries.** Time entries reference their task through a composite foreign key `(task_id, user_id) → tasks(id, user_id)`, so an entry can't point at another user's task even through a bug.
- **Strict input.** Route ids must be UUIDs. Request bodies and query strings are strict: unknown fields are rejected with 400.

The test suite probes every task, timer and time-entry route as a second user (see [Tests](#tests)).

### Timer and time entries

- **One running timer per user.** A *running* entry is one with no end time. A partial unique index on `time_logs(user_id) WHERE end_time IS NULL` allows at most one per user.
- **No overlapping entries.** An exclusion constraint does this: `EXCLUDE USING gist (user_id WITH =, tstzrange(start_time, end_time, '[)') WITH &&)`, using `btree_gist`.
  - A running entry counts as open-ended.
  - Back-to-back entries may touch.
  - A check constraint keeps `end_time >= start_time`.
- **Server-stamped times.** Start and stop take no body. The server records both times, and the client never sends a timestamp.
- **Starting while another timer runs.** Returns 409 `TIMER_ALREADY_RUNNING` with the running entry, so the UI can offer to switch. Concurrent starts on the same task are serialised by a row lock on that task. Starts on different tasks can race past the application's check; the database constraint then rejects all but one, and those requests also get the clean 409, never a 500.
- **Status changes.** Starting a timer on a Pending task moves it to In progress. Completing a task stops its timer. A Completed task must be reopened before tracking more time.
- **Editing entries.** Edits lock the entry row, so concurrent changes to opposite ends of the same entry both apply. If edits to different entries deadlock in the exclusion constraint, the API retries the transaction up to twice. An overlap with the committed entry returns 409. Running entries can't be edited or deleted.
- **Live elapsed time.** The client computes it from the server's `startTime` and a clock that re-renders every second. Nothing accumulates ticks.
  - The timer endpoints also return `serverTime`. The client measures its offset from the server clock and corrects for it, so a device whose clock is a few minutes off still shows the right duration.
  - The current-timer query refetches every 60 seconds and on window focus. When the running entry changes or disappears (for example, stopped on another device), the affected tasks, their entries and the summaries are refreshed.

### Daily summary and time zones

- **Time zone.** The client sends the browser's IANA time zone. It is checked for shape (named zones only, no raw offsets) and against the runtime's time-zone database. Legacy aliases such as `Asia/Calcutta` are accepted.
- **Day boundaries.** Local midnights are computed in Node with `Intl`, so 23- and 25-hour DST days are handled. SQL only ever sees UTC instants.
- **What counts.** Each entry contributes only its part that falls inside `[local midnight, min(next local midnight, now))`. A session crossing midnight is split between the two days, and a running session counts up to now.
- **Rounding.** Totals are summed in milliseconds and floored to seconds once, so the daily and weekly views always agree.
- **UTC sessions.** Each database connection runs `SET TIME ZONE 'UTC'` when it's opened. The Prisma Postgres adapter sends timestamps without an offset, so a non-UTC session time zone would otherwise shift stored times.

### AI suggestions

`POST /api/tasks/suggest` sends the user's text to `{AI_BASE_URL}/chat/completions`.

- **Input as data.** The text goes in as JSON-encoded data inside the user message. The system prompt treats it as untrusted data, never as instructions.
- **Strict output.** The model must return exactly `{title, summary, checklist}` within length limits. Anything else falls back.
- **Fallbacks.** Each fallback reason is reported in `fallbackReason`:

  | Situation | `fallbackReason` |
  |---|---|
  | Provider not configured | `not_configured` |
  | Timeout (default 8 s) | `timeout` |
  | Network error | `network_error` |
  | Non-2xx response | `provider_error` |
  | Malformed response envelope | `invalid_response` |
  | Output fails the schema | `invalid_output` |

  The fallback is a tidied version of the input, returned with `aiUsed: false`.
- **The API key** is only ever sent in the `Authorization` header to `AI_BASE_URL`. It never appears in responses or logs; logs record only the reason code and HTTP status. In production, the server refuses to start unless `AI_BASE_URL` is https.

## API

All endpoints are under `/api`. Everything except health and auth requires the session cookie.

| Method | Path | Description |
|---|---|---|
| GET | `/health` | `{status, database}`; 503 if the database is unreachable |
| POST | `/auth/signup` | `{email, name, password}` → 201 `{user}` + cookie; 409 if the email exists |
| POST | `/auth/login` | `{email, password}` → 200 `{user}` + cookie; 401 on bad credentials |
| POST | `/auth/logout` | 204; deletes the session (idempotent) |
| GET | `/auth/me` | `{user}`; 401 without a valid session |
| GET | `/tasks?status=PENDING\|IN_PROGRESS\|COMPLETED` | `{tasks}`, each with `totalSeconds`, `stoppedSeconds`, `isRunning`, `runningTimer` |
| POST | `/tasks` | `{naturalLanguageInput, title?, description?}` → 201 `{task}` (title derived from the input if omitted) |
| POST | `/tasks/suggest` | `{naturalLanguageInput}` → `{suggestion: {title, description, summary, checklist, aiUsed, fallbackReason?}}` |
| GET | `/tasks/:id` | `{task}` |
| PATCH | `/tasks/:id` | Any of `{title, description, status}` → `{task}`; completing stops the task's timer |
| DELETE | `/tasks/:id` | 204; also deletes its time entries |
| POST | `/tasks/:id/timer/start` | 201 `{timeLog, taskStatus, serverTime}`; 409 `TIMER_ALREADY_RUNNING` (with `details.runningTimer`), `TASK_COMPLETED` or `TIME_LOG_OVERLAP` |
| POST | `/tasks/:id/timer/stop` | `{timeLog, serverTime}`; 409 `NO_RUNNING_TIMER` |
| GET | `/tasks/:id/time-logs` | `{timeLogs}`, newest first |
| GET | `/timer/current` | `{runningTimer \| null, serverTime}` |
| PATCH | `/time-logs/:id` | `{startTime?, endTime?}` (ISO 8601 with offset) → `{timeLog}`; 400 on invalid range, 409 `TIMER_RUNNING` or `TIME_LOG_OVERLAP` |
| DELETE | `/time-logs/:id` | 204; 409 `TIMER_RUNNING` for a running entry |
| GET | `/summary/daily?timezone=Europe/Berlin` | `{summary: {date, dayStart, dayEnd, totalSeconds, tasksWorkedOn, tasksCompleted, openTasks, …}}` |
| GET | `/summary/weekly?timezone=Europe/Berlin` | `{weekly: {days: [{date, seconds}] ×7, totalSeconds, …}}`, oldest first |

Status codes: 400 validation (with `fields`), 401 unauthenticated, 403 disallowed origin, 404 not found or not yours, 409 conflict, 429 rate-limited.

## Running locally

**Prerequisites**
- **Node.js 22.12 or newer.** Developed and tested on Node 24.
- **PostgreSQL** with the `btree_gist` extension available. It ships with standard PostgreSQL builds. Developed against PostgreSQL 17.
- **A database role.** It needs to own the database, so it can create the extension. To run the tests it also needs the `CREATEDB` privilege, or you can create the test database yourself (see [Tests](#tests)).

**1. Install dependencies** (from the repository root; this also generates the Prisma client):

```bash
npm install
```

**2. Create a database.** With an existing PostgreSQL server, as a superuser:

```sql
CREATE ROLE tasktrack LOGIN PASSWORD 'tasktrack' CREATEDB;
CREATE DATABASE tasktrack OWNER tasktrack;
```

Or start a throwaway server with Docker. The user it creates is a superuser:

```bash
docker run -d --name tasktrack-db -p 5432:5432 \
  -e POSTGRES_USER=tasktrack -e POSTGRES_PASSWORD=tasktrack -e POSTGRES_DB=tasktrack postgres:17
```

**3. Configure the API:**

```bash
cp server/.env.example server/.env
```

The defaults match the database above (`postgresql://tasktrack:tasktrack@127.0.0.1:5432/tasktrack`). To enable AI suggestions, fill in `AI_BASE_URL`, `AI_API_KEY` and `AI_MODEL`. Without them, the suggestion endpoint uses its fallback.

**4. Apply migrations and seed the demo account:**

```bash
npm run db:deploy
npm run db:seed
```

The seed deletes and recreates only `demo@tasktrack.dev`. Its entries fall in working hours of the machine's time zone; set `SEED_TIMEZONE=Europe/Berlin` (for example) to choose another. Re-run it any time to reset the demo.

**5. Start the client and API together:**

```bash
npm run dev
```

Open <http://localhost:5173> and sign in with the demo account. The API listens on port 4000, and Vite proxies `/api` to it.

### Useful scripts (from the root)

| Script | What it does |
|---|---|
| `npm run dev` | API (tsx watch) and client (Vite) together |
| `npm run build` | Compiles the API to `server/dist` and builds the client to `client/dist` (each typechecked) |
| `npm run typecheck` | Strict typecheck of server, server tests, client and Vite config |
| `npm test` | Server test suite |
| `npm run db:deploy` | Applies pending migrations |
| `npm run db:migrate` | `prisma migrate dev`, for creating new migrations during development (needs `CREATEDB` for Prisma's shadow database) |
| `npm run db:seed` | (Re)creates the demo account |

## Tests

```bash
npm test
```

The suite runs Vitest and Supertest against the Express app in-process, backed by a **real PostgreSQL database**. The dev server doesn't need to be running.

- **Test database.** It uses its own database, `tasktrack_test` on the same server by default. Override it with `TEST_DATABASE_URL`.
  - Global setup creates the database if it's missing, which needs `CREATEDB`. Without that privilege, create it yourself and give it to the role.
  - Global setup then applies the migrations.
  - The suite requires a database name ending in `_test`. Before truncating tables, the reset helper checks PostgreSQL's current database name on the same connection.
  - The app under test never loads `server/.env`. (The `prisma migrate deploy` step reads it through `prisma.config.ts`, but a variable already set, such as the test `DATABASE_URL`, is never overridden.)
- **Isolation.** Test files run one at a time, and each one resets its own tables.
- **AI provider.** Mocked at the HTTP layer by a small local server on port 47231; change it with `TEST_AI_PORT`.

Coverage includes:
- **Auth:** auth flows and cookie flags (including `Secure` in production), session invalidation on logout, and the origin check.
- **Rate limits:** login limits, per IP and per email.
- **Isolation:** a second user gets 404 on every task, timer and time-entry route, with the same body as for a nonexistent id.
- **Timer:** start and stop rules, including concurrent starts and a deliberately lost race at the database.
- **Time entries:** edit validation, the no-overlap rule, and concurrent edits.
- **Summary:** totals for sessions crossing local midnight in several time zones, DST, running timers, and rounding.
- **AI fallback:** every failure mode.

## Deployment

The intended setup is a **Neon** Postgres database, the **API on Render** and the **client on Vercel**. The config files are in the repo. They haven't been exercised against live Render or Vercel accounts from here, so use the checklist at the end to confirm a deployment.

### 1. Database (Neon)

Create a project and copy the **direct** connection string: the host *without* `-pooler`, with `?sslmode=require`.

> **Pooled-URL caveat.** The API pins each connection's session time zone to UTC (see [Daily summary](#daily-summary-and-time-zones)). Through a transaction-mode pooler such as Neon's `-pooler` endpoint, session settings aren't guaranteed to apply to the connection that runs your query. Use the direct URL. If you must use the pooled one, also run `ALTER ROLE <your_role> SET timezone = 'UTC';` once, so every server connection defaults to UTC. The API logs a warning at startup when `DATABASE_URL` looks pooled.

The migrations create the `btree_gist` extension, so the role in the URL must be allowed to do that. The role that owns a Neon database normally can.

### 2. API (Render)

Create a **Blueprint** from `render.yaml`. It defines one web service:

| Setting | Value |
|---|---|
| Build | `npm ci --include=dev && npm run build -w server` |
| Start | `npm run db:deploy -w server && npm run start -w server` |
| Health check | `/api/health` |

Migrations run before the server starts on each deploy and restart. `prisma migrate deploy` only applies pending migrations, under an advisory lock. Render's `preDeployCommand` would be the cleaner place, but it requires a paid instance type.

Environment variables:

| Variable | Value |
|---|---|
| `NODE_ENV` | `production` (set by the Blueprint) |
| `DATABASE_URL` | The Neon direct connection string |
| `CLIENT_ORIGINS` | The exact client origin(s), comma-separated, e.g. `https://tasktrack.vercel.app`. Used for CORS and the origin check; required in production. |
| `TRUST_PROXY` | The Blueprint sets `2` for the Vercel rewrite followed by Render's proxy, so per-IP rate limits use the client's address. Set it to `1` for a Render-only deployment. A fixed hop count assumes the same proxy path length for client requests. **Trade-off:** the Render URL is public, so a caller who skips Vercel has one fewer hop and can choose the address the per-IP limit sees. The per-IP limit is therefore defence in depth. The real brute-force control is the per-email limit (5 failed logins per account per 15 minutes), which doesn't depend on IPs. Making the per-IP limit spoof-proof would need the API to accept only traffic that provably came through Vercel, and that isn't set up here. [Express proxy settings](https://expressjs.com/en/guide/behind-proxies/) |
| `SESSION_TTL_DAYS` | Default `7` |
| `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL` | Optional. `AI_BASE_URL` must be https in production. |
| `AI_TIMEOUT_MS` | Optional; default `8000` |

After the API has applied its migrations, seed the demo account locally from the repository root. Use the same direct Neon connection string you set on Render. Render's free web service has no shell access. [Render shell access](https://render.com/docs/ssh)

```bash
npm ci --include=dev
NODE_ENV=development DATABASE_URL='postgresql://ROLE:PASSWORD@HOST/DATABASE?sslmode=require' npm run db:seed
```

Replace the placeholder URL with the full string copied from Neon. The command runs the seed script via `tsx`, and the supplied `DATABASE_URL` takes precedence over `server/.env`. Rerunning it replaces the demo account and its data.

### 3. Client (Vercel)

Import the repository and set **Root Directory** to `client`. `client/vercel.json` does the following:
- Installs from the repository root (`cd .. && npm ci --include=dev`), because this is an npm workspace and the client extends `../tsconfig.base.json`.
- Builds with `npm run build`, output `dist`.
- Rewrites `/api/:path*` to the API. **Replace `YOUR-RENDER-SERVICE` in `client/vercel.json` with your Render hostname.** Vercel rewrites can't read environment variables.
- Falls back to `index.html` for client routes such as `/tasks/:id` and `/summary`.

Because the browser talks only to the Vercel origin, the session cookie is first-party and no CORS is involved. Set `CLIENT_ORIGINS` on the API to the Vercel URL.

### Post-deploy checklist

- `GET https://<api>/api/health` returns `{"status":"ok","database":"ok"}`.
- `GET https://<client>/api/health` returns the same through the rewrite.
- Signing up on the client sets a `tasktrack_sid` cookie for the client's domain, with `Secure; HttpOnly; SameSite=Lax`.
- A POST from the app succeeds. If it returns 403 `ORIGIN_NOT_ALLOWED`, `CLIENT_ORIGINS` doesn't exactly match the client's origin.
- Opening `https://<client>/summary` directly loads the app, which confirms the SPA fallback works.

## Known limitations

- **In-memory rate limits.** Counters live in the API process, which is right for one instance. Several instances would need a shared store.
- **The per-IP limit can be sidestepped by calling the Render URL directly** (see `TRUST_PROXY` above). The per-email limit still applies.
- **No email verification or password reset.** Duplicate signup therefore returns 409, as described above.
- **No pagination.** The task list and time-entry lists are unpaginated.
- **The current-timer poll runs every 60 s.** A timer stopped on another device can take up to a minute to disappear, unless the window regains focus sooner.
- **The AI provider used during development returns 403.** The fallback path is what users currently see. The happy path is covered by tests against a mock provider.
