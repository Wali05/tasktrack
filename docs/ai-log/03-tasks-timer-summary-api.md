# 03 — Tasks, AI suggestion, timer, time logs and summary API

Model: claude-opus-5-5 (effort: medium) · Claude Code session `34fdfa84-ee39-4504-b0a8-1b8f09215d84`

## Prompt (verbatim)

```text
Good work, especially catching the timezone offset; that would have quietly broken every duration later. Keep that UTC pinning.

Next is the whole backend for tasks, time tracking and the summary, behind requireAuth. Ownership is the core rule: every task and time-log query is scoped to the authenticated user in the query itself, not checked after fetching, and a resource that belongs to someone else returns 404, never 403, so IDs can't be probed. Validate params as UUIDs and bodies with Zod, cap string lengths, and reject unknown fields.

Tasks need full CRUD with status Pending, In Progress or Completed, and a list endpoint that can filter by status and includes each task's total tracked time and whether its timer is running. Creating a task takes the user's natural-language input. Add a separate suggestion endpoint that sends that input to an OpenAI-compatible chat completions API and returns a cleaner title and a short structured description, so the client can show it as an editable suggestion before saving. The provider is configured through AI_BASE_URL, AI_API_KEY and AI_MODEL; I'll fill those in. The free route I'm using currently returns 403, so the fallback path matters more than the happy path. Treat the model's output as untrusted: the user text goes in as data, never as instructions; the response must parse into a strict schema with length limits; and anything else, including timeouts (keep it short, around 8 seconds), non-2xx responses or invalid JSON, falls back to a tidied version of the raw input with a flag saying the AI wasn't used. Rate-limit this endpoint per user, and the key must never reach the client or the logs.

For the timer, I want one active timer per user, which the partial unique index already enforces. Start and stop are explicit endpoints on a task, and the server stamps both times; the client never sends timestamps for a running timer. Starting while another timer is running returns 409 with the running entry so the UI can offer to switch, and a race between two starts must also end in a clean 409 from the unique violation, not a 500. Stopping when nothing is running on that task returns 409. Starting a timer on a Pending task moves it to In Progress, and completing a task stops its running timer. Time logs also need list, edit and delete for stopped entries. Edits must keep end after start, can't be in the future, and are capped at 24 hours per entry, and a running entry can't be edited. Include an endpoint that returns the current running timer, so the client can restore it after a refresh.

The daily summary must be computed for the user's local day, not the server's. Take an IANA timezone from the client, validate it, and return the tasks worked on today, total time tracked today, tasks completed today, and tasks still Pending or In Progress. Count only the part of each session that overlaps the local day, so a session that crosses midnight is split, and a running session counts up to now. Add a weekly endpoint with per-day totals for the last seven local days using the same overlap logic; I'll use it for a chart.

Before building, tell me in a few sentences whether you'd rather auto-stop the previous timer on start instead of returning 409, and why; then go with 409 unless you see a real problem. Keep routes, controllers, services and repositories separated as before, and no git commands. Verify with curl using two separate users: user B gets 404 on every one of user A's task and time-log endpoints, including the timer; double start and the start race give 409; a stop and start one after the other produce a correct duration; and the summary handles a session that crosses midnight. Run the typecheck.
```

## Claude's final reply (verbatim)

The tasks, time-tracking and summary backend is built and passes every check you listed, using two separate users. Typecheck is clean for server and client, and both build. No git commands were run.

## Endpoints (all behind `requireAuth`)

| Area | Endpoints |
|---|---|
| Tasks | `GET /api/tasks?status=…`, `POST /api/tasks`, `GET/PATCH/DELETE /api/tasks/:id` |
| Suggestion | `POST /api/tasks/suggest`, limited to 10 per minute per user |
| Timer | `POST /api/tasks/:id/timer/start`, `POST /api/tasks/:id/timer/stop`, `GET /api/timer/current` |
| Time logs | `GET /api/tasks/:id/time-logs`, `PATCH/DELETE /api/time-logs/:id` |
| Summary | `GET /api/summary/daily?timezone=…`, `GET /api/summary/weekly?timezone=…` |

**Ownership:** every query filters on `userId` in its `WHERE` clause; nothing is checked after fetching. Timer start, timer stop and status changes also lock the task row, so a timer can't start on a task that's being completed at the same moment.

**Inputs:** route IDs must be UUIDs, unknown fields are rejected by name, and strings are capped (input 1000, title 200, description 2000) with control and bidi characters stripped. Start and stop reject any body, so a client can't send timestamps.

## Bugs found and fixed while testing
1. **Weekly chart showed full 24-hour days with no work in them.** Postgres's `GREATEST`/`LEAST` ignore NULLs, so a day with no logs measured as a whole day. Fixed with a filter that only counts real rows; empty days now return 0.
2. **`Asia/Kolkata` returned 500.** Node rewrites `Asia/Kolkata` to the legacy name `Asia/Calcutta`, and this Debian Postgres doesn't know legacy names. Browsers can send the legacy name themselves, so I moved local-day arithmetic out of Postgres entirely. Node now computes each local midnight with `Intl` and SQL only receives UTC instants. Both names work, and I checked DST days (23 and 25 hours), UTC+14 and UTC−11, and Santiago, where DST skips midnight.

## Verified with curl
- **Ownership:** user B got 404 on all 11 of user A's task, timer and time-log endpoints, including A's running entry. B's own lists and summary show none of A's data, and A's data was unchanged.
- **Double start:** 409 with the running entry in `details.runningTimer`. Stopping on a task with no timer gives 409 too.
- **Start race:**
  - Deterministic test: I held an uncommitted running entry open in `psql`. The API's insert collided on the unique index, and the API returned a clean 409 carrying that row.
  - Live test: 5 rounds of 8 parallel starts, plus 8 parallel starts on one task. Exactly one 201 each time, and no 500s.
- **Duration:** stop then start, 2.29 s apart, gave `durationSeconds: 2`.
- **Crossing midnight:** a 23:00Z→01:30Z session splits 3600/5400 in UTC, falls entirely on today in Kolkata, and entirely on yesterday in New York. A running session counts up to now in both daily and weekly.
- **Edits:** end before start, future end, over 24 hours, and times without a timezone all give 400. Editing or deleting a running entry gives 409.
- **Status rules:** starting on a Pending task moves it to In Progress. Completing a task stops its timer and sets the completion time; reopening clears it.
- **AI fallback**, tested against a mock provider: 403, 500, the 10-second timeout (fell back at 8.01 s), HTML, a bad envelope, an extra key, an over-long title and plain prose all fell back with `aiUsed: false` and a reason. A valid reply, and one wrapped in a ```json fence, were accepted.
  - **Prompt injection:** the user's text is sent JSON-encoded inside the user message only.
  - **Key:** zero occurrences in any log.

## Decisions to review
- **Starting a timer on a Completed task returns 409 `TASK_COMPLETED`** rather than reopening it silently.
- **New column `completed_at`**, with a check constraint that it's set exactly when the status is Completed. "Completed today" depends on it.
- **The 24-hour cap applies to edits only.** A timer left running overnight can still be stopped normally. Overlapping entries aren't prevented.
- **`title` is optional on create.** If omitted, it's derived from the input the same way as the fallback.
- **`totalSeconds` includes the running timer up to the response time.** The client can tick it forward from when the response arrived.
- **`fallbackReason` is returned to the client** (`provider_error`, `timeout`, and so on). It's useful for debugging and carries no provider details; drop it if you'd rather not expose it.
- **The suggestion rate limit is kept in memory**, like the login limits, so it's correct for one server instance only.
- **Test data:** I left the test users in the local database. One empty-timezone error lists two messages instead of one, which is cosmetic.

To enable AI, fill in `AI_BASE_URL`, `AI_API_KEY` and `AI_MODEL` in `server/.env`. With any of them empty, the endpoint returns the tidied fallback with `fallbackReason: "not_configured"`.


## Working trace

Intermediate messages and the commands/edits Claude ran while working, in order. Long commands are cut to their first lines; the full stream is in `raw/`.

> **Auto-stop vs 409:** I'd keep the 409.
> - Auto-stop changes data the user didn't touch. If a timer is running in another tab or on another device, a stray click on Start would quietly end it, and the user may not notice for hours.
> - A 409 that carries the running entry lets the UI say "Stop *X* and start *Y*?". The user stays in control at the cost of one extra request (stop, then start).
> - Concurrent starts also behave the same as the single-request case, because both end in the same clean 409.
> 
> The one weakness is that switching takes two calls and isn't atomic: if the start fails after the stop, nothing is running. That isn't a real problem, and an atomic `?switch=true` option can come later if the UI wants it. Going with 409.
> 
> One schema gap first: "tasks completed today" needs a completion timestamp, and `tasks` has none. I'm adding `completed_at`, plus a check constraint so it's set exactly when the status is `COMPLETED`.

- `Bash: cd /workspace/suntek/tasktrack/server && python3 - <<'EOF'
p='prisma/schema.prisma'
s=open(p).read()
s=s.replace('''  status               TaskStatus @default(PENDING)
''','''  status               TaskStatus @default(PENDING)
  // Set exactly when status = COMPLETED (CHECK tasks_completed_at_matches_status).`
> Migration applied. Next, shared infrastructure: error `details` for the 409 payload, param and query validation that rejects unknown fields by name, text normalisers, and the AI config.

- `Bash: cd /workspace/suntek/tasktrack/server/src && cat > lib/errors.ts <<'EOF'
export type FieldErrors = Record<string, string[]>;

export interface AppErrorOptions {
  /** Field-level validation messages, keyed by field path. */
  fields?: FieldErrors;`
> Now the repositories. Every query takes `userId` and filters on it in the `WHERE` clause itself. Raw SQL is only used for row locks and the duration and overlap aggregates.

- `Bash: cd /workspace/suntek/tasktrack/server/src && grep -n "export.*TaskStatus\|export \* from" generated/prisma/client.ts generated/prisma/enums.ts | head; cat > repositories/task.repository.ts <<'EOF'
import { Prisma, type TaskStatus } from "../generated/prisma/client.js";
import { prisma, type DbClient } from "../db/prisma.js";

/*
 * Every function takes the owner's userId and puts it in the W`
> Repositories typecheck. Next, the task schemas, the shared fallback tidier, the AI client, and the suggestion service.

- `Bash: cd /workspace/suntek/tasktrack/server/src && cat >> lib/text.ts <<'EOF'

/** Keeps the text as typed (spacing, line breaks) but removes unsafe characters and outer whitespace. */
export function stripUnsafe(value: string): string {
  return value.replace(/\r\n?/g, "\n").replace(UNSAFE_CHARS, "").trim();
}`
> Now the services: task CRUD with tracked totals, the timer (start, stop, current), time-log edit and delete, and the summary.

- `Bash: cd /workspace/suntek/tasktrack/server/src && python3 - <<'EOF'
p='repositories/task.repository.ts'
s=open(p).read()
s=s.replace('''  /** Total tracked whole seconds''','''  listCompletedBetween(userId: string, start: Date, end: Date, db: DbClient = prisma) {
    return db.task.findMany({
      where: { userId, status: "COMPLETED", completedAt: { gte: start, lt: end } },`
> `prisma migrate dev` no longer regenerates the client in Prisma 7. Regenerating:

- `Bash: npx prisma generate 2>&1 | grep Generated; npx tsc --noEmit -p . 2>&1 | head`
> Typecheck is clean. Now controllers, routes, the per-user suggestion rate limit, and the wiring in `app.ts`:

- `Bash: cd /workspace/suntek/tasktrack/server/src && cat >> middleware/rateLimit.ts <<'EOF'

/**
 * AI suggestions: per authenticated user (mount after requireAuth), so one account
 * can't burn the provider quota. Counted even when the fallback is used.
 */`
> Server typechecks. I'm also adding the new `details` field to the client's error type so the 409's running-timer payload is typed there. Then I'll start the stack.

- `Bash: cd /workspace/suntek/tasktrack && python3 - <<'EOF'
p='client/src/lib/api.ts'
s=open(p).read()
s=s.replace('''/** Mirrors the server's error body: { error: { code, message, fields? } }. */
export interface ApiErrorBody {
  error: { code: string; message: string; fields?: Record<string, string[]> };`
> The stack is up. First pass: task CRUD, validation, and the timer lifecycle with a measured duration.

- `Bash: mkdir -p /tmp/tt && cat > /tmp/tt/lib.sh <<'EOF'
B=http://localhost:5173/api
O='Origin: http://localhost:5173'
# r <jar> <METHOD> <path> [json-body]  → prints "<status> <body>"
r() { local jar=$1 m=$2 p=$3 d=${4-}
  if [ -n "$d" ]; then curl -s -b /tmp/tt/$jar -c /tmp/tt/$jar -H "$O" -H 'Content-Type: application/json' -X $m -d "$d" -w '\n%{http_code}' "$B$p"`
- `Bash: cd /tmp/tt && python3 - <<'EOF'
p='lib.sh'; s=open(p).read()
s=s.replace('''| { body=$(head -n -1); code=$(tail -n 1); echo "$code $body"; }; }''','''| { out=$(cat); echo "$(tail -n 1 <<<"$out") $(head -n -1 <<<"$out")"; }; }''')
open(p,'w').write(s)
EOF
. ./lib.sh; read T1 T2 < tasksA`
- `Bash: cd /tmp/tt && . ./lib.sh; read T1 T2 < tasksA; read EA EB < users; DB=postgresql://tasktrack:tasktrack@127.0.0.1:5432/tasktrack
code A POST /tasks/$T2/timer/stop
UA=$(psql -X -tA $DB -c "select id from users where email='$EA'")
s "Deterministic race: uncommitted running entry held by another transaction"
( psql -X -q $DB <<SQL
BEGIN;`
- `Bash: cd /tmp/tt && . ./lib.sh; rm -f C; EC="uc$RANDOM@example.com"; code C POST /auth/signup "{\"email\":\"$EC\",\"name\":\"User C\",\"password\":\"correct horse\"}"
TA=$(body C POST /tasks '{"naturalLanguageInput":"design review"}' | jq -r .task.id); TB=$(body C POST /tasks '{"naturalLanguageInput":"write tests"}' | jq -r .task.id); TC=$(body C POST /tasks '{"naturalLanguageInput":"deploy"}' | j`
- `Bash: cd /tmp/tt && . ./lib.sh; r C GET '/summary/daily?timezone=Asia/Kolkata' | cut -c1-120; node -e 'console.log(new Intl.DateTimeFormat("en-US",{timeZone:"Asia/Kolkata"}).resolvedOptions().timeZone)'; grep -iE "time zone" /tmp/dev.log | head -2; psql -X -tA postgresql://tasktrack:tasktrack@127.0.0.1:5432/tasktrack -c "select name from pg_timezone_names where name in ('Asia/Kolkata','Asia/Calcut`
- `Bash: cd /workspace/suntek/tasktrack/server/src && cat > lib/timezone.ts <<'EOF'
/*
 * Local-day boundaries for an IANA time zone, computed with Intl (Node's ICU data knows
 * every zone and legacy alias, e.g. both "Asia/Kolkata" and "Asia/Calcutta"). Results are
 * plain UTC instants, so SQL never needs the zone name: the database's own tz data, which
 * may lack legacy aliases, is irrelevant.`
- `Bash: sleep 1; cd /tmp/tt && . ./lib.sh; rm -f D; ED="ud$RANDOM@example.com"; code D POST /auth/signup "{\"email\":\"$ED\",\"name\":\"User D\",\"password\":\"correct horse\"}"
TA=$(body D POST /tasks '{"naturalLanguageInput":"design review"}' | jq -r .task.id); TB=$(body D POST /tasks '{"naturalLanguageInput":"write tests"}' | jq -r .task.id); TC=$(body D POST /tasks '{"naturalLanguageInput":"depl`
- `Bash: awk '/API listening/{last=NR} /Raw query failed/{print NR}' /tmp/dev.log | tail -1 | xargs -I{} echo "last 500 at log line {}"; echo "last restart at line $(grep -n 'API listening' /tmp/dev.log | tail -1 | cut -d: -f1)"
cat > /tmp/tt/mock.mjs <<'EOF'
import http from "node:http";
import fs from "node:fs";
let mode = "ok";
const reply = (res, status, body, type = "application/json") => { res.`
- `Bash: cd /tmp/tt && J='Content-Type: application/json'; IN='{"naturalLanguageInput":"  write the quarterly report for finance. include charts and send to Maria by friday  "}'
sug() { curl -s -b /tmp/tt/$1 -H "$J" -X POST -d "$2" -w ' [%{http_code} %{time_total}s]' localhost:4200/api/tasks/suggest; }
mode() { curl -s -o /dev/null -X POST -d "$1" localhost:4300/__mode; }
for m in ok fenced extra_key`
- `Bash: cd /tmp/tt && J='Content-Type: application/json'; IN='{"naturalLanguageInput":"call the dentist tomorrow"}'
sug() { curl -s -b /tmp/tt/$1 -H "$J" -X POST -d "$2" -w ' [%{http_code} %{time_total}s]' localhost:4200/api/tasks/suggest; }
mode() { curl -s -o /dev/null -X POST -d "$1" localhost:4300/__mode; }
echo "### timeout: provider takes 10s (user B)"; mode slow; sug B "$IN"; echo
echo; echo `
- `Bash: ps -eo pid,args | grep -E "mock\.mjs|tsx src/index\.ts$" | grep -vE "grep|watch" ; for p in $(ps -eo pid,args | awk '/node \/tmp\/tt\/mock\.mjs/ {print $1}'); do kill $p; done; for p in $(ps -eo pid,args | awk '/tsx src\/index\.ts$/ && !/watch/ && !/awk/ {print $1}'); do kill -TERM $p; done; sleep 1.5; ps -eo args | grep -E "mock\.mjs|tsx src/index\.ts$" | grep -vE "grep|watch" || echo "stan`
- `Bash: cd /tmp/tt && . ./lib.sh; read T1 T2 < tasksA
s "status filter"; for st in PENDING IN_PROGRESS COMPLETED; do echo "$st: $(body A GET "/tasks?status=$st" | jq -c '[.tasks[] | .status] | unique')"; done
s "update: title whitespace/control chars normalised, description cleared with null"; body A PATCH /tasks/$T1 "{\"title\":\"  Fix\\n login\\u0000   bug \",\"description\":null}" | jq -c '.task `
> The tasks, time-tracking and summary backend is built and passes every check you listed, using two separate users. Typecheck is clean for server and client, and both build. No git commands were run.
> 
> ## Endpoints (all behind `requireAuth`)
> 
> | Area | Endpoints |
> |---|---|
> | Tasks | `GET /api/tasks?status=…`, `POST /api/tasks`, `GET/PATCH/DELETE /api/tasks/:id` |
> | Suggestion | `POST /api/tasks/suggest`, limited to 10 per minute per user |
> | Timer | `POST /api/tasks/:id/timer/start`, `POST /api/tasks/:id/timer/stop`, `GET /api/timer/current` |
> | Time logs | `GET /api/tasks/:id/time-logs`, `PATCH/DELETE /api/time-logs/:id` |
> | Summary | `GET /api/summary/daily?timezone=…`, `GET /api/summary/weekly?timezone=…` |
> 
> **Ownership:** every query filters on `userId` in its `WHERE` clause; nothing is checked after fetching. Timer start, timer stop and status changes also lock the task row, so a timer can't start on a task that's being completed at the same moment.
> 
> **Inputs:** route IDs must be UUIDs, unknown fields are rejected by name, and strings are capped (input 1000, title 200, description 2000) with control and bidi characters stripped. Start and stop reject any body, so a client can't send timestamps.
> 
> ## Bugs found and fixed while testing
> 1. **Weekly chart showed full 24-hour days with no work in them.** Postgres's `GREATEST`/`LEAST` ignore NULLs, so a day with no logs measured as a whole day. Fixed with a filter that only counts real rows; empty days now return 0.
> 2. **`Asia/Kolkata` returned 500.** Node rewrites `Asia/Kolkata` to the legacy name `Asia/Calcutta`, and this Debian Postgres doesn't know legacy names. Browsers can send the legacy name themselves, so I moved local-day arithmetic out of Postgres entirely. Node now computes each local midnight with `Intl` and SQL only receives UTC instants. Both names work, and I checked DST days (23 and 25 hours), UTC+14 and UTC−11, and Santiago, where DST skips midnight.
> 
> ## Verified with curl
> - **Ownership:** user B got 404 on all 11 of user A's task, timer and time-log endpoints, including A's running entry. B's own lists and summary show none of A's data, and A's data was unchanged.
> - **Double start:** 409 with the running entry in `details.runningTimer`. Stopping on a task with no timer gives 409 too.
> - **Start race:**
>   - Deterministic test: I held an uncommitted running entry open in `psql`. The API's insert collided on the unique index, and the API returned a clean 409 carrying that row.
>   - Live test: 5 rounds of 8 parallel starts, plus 8 parallel starts on one task. Exactly one 201 each time, and no 500s.
> - **Duration:** stop then start, 2.29 s apart, gave `durationSeconds: 2`.
> - **Crossing midnight:** a 23:00Z→01:30Z session splits 3600/5400 in UTC, falls entirely on today in Kolkata, and entirely on yesterday in New York. A running session counts up to now in both daily and weekly.
> - **Edits:** end before start, future end, over 24 hours, and times without a timezone all give 400. Editing or deleting a running entry gives 409.
> - **Status rules:** starting on a Pending task moves it to In Progress. Completing a task stops its timer and sets the completion time; reopening clears it.
> - **AI fallback**, tested against a mock provider: 403, 500, the 10-second timeout (fell back at 8.01 s), HTML, a bad envelope, an extra key, an over-long title and plain prose all fell back with `aiUsed: false` and a reason. A valid reply, and one wrapped in a ```json fence, were accepted.
>   - **Prompt injection:** the user's text is sent JSON-encoded inside the user message only.
>   - **Key:** zero occurrences in any log.
> 
> ## Decisions to review
> - **Starting a timer on a Completed task returns 409 `TASK_COMPLETED`** rather than reopening it silently.
> - **New column `completed_at`**, with a check constraint that it's set exactly when the status is Completed. "Completed today" depends on it.
> - **The 24-hour cap applies to edits only.** A timer left running overnight can still be stopped normally. Overlapping entries aren't prevented.
> - **`title` is optional on create.** If omitted, it's derived from the input the same way as the fallback.
> - **`totalSeconds` includes the running timer up to the response time.** The client can tick it forward from when the response arrived.
> - **`fallbackReason` is returned to the client** (`provider_error`, `timeout`, and so on). It's useful for debugging and carries no provider details; drop it if you'd rather not expose it.
> - **The suggestion rate limit is kept in memory**, like the login limits, so it's correct for one server instance only.
> - **Test data:** I left the test users in the local database. One empty-timezone error lists two messages instead of one, which is cosmetic.
> 
> To enable AI, fill in `AI_BASE_URL`, `AI_API_KEY` and `AI_MODEL` in `server/.env`. With any of them empty, the endpoint returns the tidied fallback with `fallbackReason: "not_configured"`.


## My review of this step

Checked: typecheck clean. I wrote my own curl script (two fresh users, A and B) instead of relying on Claude's report. Observed results:
- B got 404 on GET, PATCH and DELETE of A's task, on stopping A's timer, on listing A's time logs, and on PATCH/DELETE of A's time log. B's task list and summary were empty, and B's `/timer/current` was null while A's timer ran.
- Start returned 201. A double start on the same task returned 409, and starting a second task while one ran also returned 409. Sending a `startTime` in the body returned 400 (the client can't set timestamps).
- A stop after about 3 s recorded `durationSeconds: 3`. Edits with end before start, a 30-hour entry, and an end in the future each returned 400. An unknown `userId` field on PATCH returned 400.
- Completing the task set `completedAt`. The daily summary in Asia/Kolkata showed the task as worked on and completed, the other task as open, and a total of 3 s. The weekly endpoint put the 3 s on today. An invalid timezone returned 400.
- The suggestion endpoint fell back cleanly (`aiUsed: false`, `fallbackReason: provider_error`), because the free provider route currently returns 403 for this account. This is expected; the fallback is what I asked for.
- After logout, the old cookie returned 401.

Accepted the 409-on-start decision and the `completed_at` column Claude added (needed for "completed today"). Astra's review of step 2 was folded into a later fix prompt: one real finding was that the per-email login limiter counted 400 validation errors against the account, and another was that the UTC pinning through the pg `options` string could be dropped if the connection URL carries its own `options`. Its "missing files" finding was an artifact of me diffing without untracked files, so I ignored it.
