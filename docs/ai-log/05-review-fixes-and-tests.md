# 05 — Backend review fixes and the server test suite

Model: claude-opus-5-5 (effort: medium) · Claude Code session `34fdfa84-ee39-4504-b0a8-1b8f09215d84`

## Prompt (verbatim)

```text
I went through the UI in a browser: signup, the suggestion flow with the fallback note, the running bar, the switch dialog and the summary chart all work, and the layout looks right. Good job on deriving live time from stoppedSeconds plus startTime.

A second review of the backend turned up issues I confirmed myself, so fix these before we write tests. The most visible one: posting a task with an unknown field named toString returns 500 instead of 400, because the field-error map is a plain object and inherits from Object.prototype. Build it on a null-prototype object.

Time-log edits can currently produce overlapping entries for the same user, and the summaries then count both. A user's sessions must never overlap, including against the running one. Enforce this in the database with an exclusion constraint on the time range per user, treating a running entry as open-ended, and map a conflict to 409 with a clear message. Edits should also lock the row inside the transaction, so two concurrent PATCHes changing opposite bounds can't silently overwrite each other.

In the summary queries, a timer started after the captured "now" can produce a negative overlap that subtracts time. Clamp the window to now and only aggregate positive intersections. Daily and weekly also round differently: daily floors per task before summing, weekly floors once. Sum at millisecond precision and floor once, so the same day reports the same total in both. The timezone formatter cache keeps a separate entry for every case variant of a zone name, so it can be grown without bound. Normalise the key to the canonical zone and cap the cache size. Finally, refuse to start in production if AI_BASE_URL isn't https, since the bearer key goes to that URL.

Then add an automated test suite for the server with Vitest and Supertest against a real Postgres test database, not mocks. Cover the things that actually matter for this app: auth flows and cookie flags, session invalidation on logout, the origin check, the login rate limit, cross-user access returning 404 on every task, timer and time-log route, timer start/stop rules including the concurrent-start race, time-log edit validation including the new overlap rule, summary totals for a session crossing local midnight, and the AI suggestion fallback with the provider mocked at the HTTP layer. The tests should create and clean up their own database state, run with a single npm script, and not need the dev server running. No git commands. Run the full suite and the typecheck, and show me the result.
```

## Claude's final reply (verbatim)

All six fixes are in, and the new server suite passes: **123 of 123 tests in 8 files**. The typecheck is clean across server source, server tests and client. No git commands were run.

```
 Test Files  8 passed (8)
      Tests  123 passed (123)
   Duration  29.70s
```

| File | Tests | Covers |
|---|---|---|
| `auth.test.ts` | 29 | Signup, login and `/me`; cookie flags (`HttpOnly`, `SameSite=Lax`, `Path`, expiry, and `Secure` under production); identical 401 for wrong password and unknown email; the 72-byte cap; session rotation; logout deletes the session row; expired and forged cookies; origin check (evil origin, `null`, lookalikes, bad Referer, allowed origin, no header, safe methods); CORS; `toString`/`constructor`/`__proto__` give 400 |
| `ownership.test.ts` | 22 | User B gets 404 on all 9 task, timer and time-log routes against both A's stopped and running entries. Each response matches the one for a nonexistent ID, and A's data is unchanged afterwards. All 14 protected routes return 401 without a session |
| `timer.test.ts` | 11 | Server-stamped times with an exact 90 s duration (clock frozen); client timestamps rejected; Pending moves to In Progress; 409s with the running entry; completing stops the timer; races (8 parallel starts ×3 rounds, same-task starts, and a blocked insert held open in `psql`) |
| `timeLogs.test.ts` | 18 | Edit validation; running entries can't be edited; overlap gives 409 naming the conflicting entry; the running timer is open-ended; back-to-back entries allowed; overlap is per user; the database itself rejects overlaps; concurrent edits to opposite bounds both apply |
| `summary.test.ts` | 14 | Midnight crossing in UTC, Kolkata (also as `Asia/Calcutta` and `asia/kolkata`) and New York; Berlin's 23-hour DST day; running timers count to now; a timer starting after "now", and an end after "now", don't distort totals; daily and weekly totals agree |
| `suggestion.test.ts` | 16 | Against a local HTTP mock of the provider: valid reply, fenced JSON, 403, 500, HTML, bad envelope, prose, extra key, over-long or wrong-typed output, and timeout all fall back. The key is sent only as the bearer header and never appears in responses or logs; user text goes in as JSON data; per-user 10/min limit |
| `rateLimit.test.ts` | 4 | Malformed requests don't lock an account; 5 failed logins give 429 before any bcrypt work (timed); other accounts are unaffected; the per-IP cap is exactly 20 |
| `unit.test.ts` | 9 | Production refuses a non-https `AI_BASE_URL`; the timezone cache stays at one entry across 300 spellings and stays bounded across all zones; null-prototype field errors |

## How the tests work
- **Run them:** `npm test` from the root. The dev server doesn't need to be running.
- **Database:** they use a separate `tasktrack_test` database, created and migrated automatically (override with `TEST_DATABASE_URL`).
  - They refuse to run against any database whose name doesn't end in `_test`.
  - `.env` is never loaded under test.
  - The dev database still had 30 users, 27 tasks and 19 time logs after the run, as before.
- **Isolation:** files run one after another and reset their own tables. Summary and timer tests freeze only the `Date` clock.
- **AI provider:** mocked by a real local HTTP server on port 47231 (change with `TEST_AI_PORT`).

## The fixes
1. **`toString` 500:** reproduced first: `toString`, `constructor`, `__proto__` and `hasOwnProperty` all threw. Field errors are now built on a null-prototype object.
2. **Overlapping entries:**
   - **Constraint:** a new migration adds `time_logs_no_overlap`, an exclusion constraint per user using `btree_gist`. A running entry counts as open-ended, and back-to-back entries are allowed. The dev database had no existing overlaps, so it applied cleanly.
   - **Conflict response:** an overlap returns 409 `TIME_LOG_OVERLAP`, with the conflicting entry in `details`.
   - **Locking:** edits now lock the row and validate inside the transaction.
   - **Concurrent starts:** whichever constraint Postgres hits first, the start path still returns the right 409.
3. **Summary arithmetic:** windows are clamped to "now", only positive overlaps are summed, and totals are summed in milliseconds and floored once. Daily and weekly now report the same total for the same day.
4. **Timezone cache:** keyed only by the canonical zone name and capped at 512 entries.
5. **AI over plain HTTP:** production refuses to start if `AI_BASE_URL` isn't https.

## Checking that the tests catch regressions
I reverted each fix in turn and confirmed at least one test fails.
- **Redundant guards:** dropping the clamp-to-now or the positive-overlap filter on its own wasn't caught, because the window has overlapping guards that cover for each other. I added a test for an end time recorded after "now" (the clamp's own case), and confirmed that removing the redundant guards together does fail.
- **Task totals:** the clamp there was also masked, by a JavaScript `Math.max(0, …)`. I changed the test so a reduced total, not just a negative one, fails it.

## Also changed
- **Timeout setting:** a new `AI_TIMEOUT_MS` (default 8000) lets the timeout test run in 300 ms instead of 8 s.
- **Env parsing:** `parseEnv()` is now a pure function, so the environment rules can be unit-tested.
- **Typecheck:** it now includes the test files.
- **Client:** no changes needed. The time-entry edit form already shows the new 409's message ("This would overlap your time entry on “X”…").


## Working trace

Intermediate messages and the commands/edits Claude ran while working, in order. Long commands are cut to their first lines; the full stream is in `raw/`.

> I'll start with the six fixes, then the test suite. Before the overlap migration, two checks: whether `btree_gist` is available (an exclusion constraint on `user_id WITH =` needs it), and whether the dev database already contains overlapping entries, which would make the migration fail.

- `Bash: DB=postgresql://tasktrack:tasktrack@127.0.0.1:5432/tasktrack
psql -X -tA $DB -c "select name, default_version, installed_version from pg_available_extensions where name='btree_gist'" -c "select datname, pg_get_userbyid(datdba) from pg_database where datname='tasktrack'" -c "select rolcreatedb from pg_roles where rolname=current_user"
echo "--- overlapping pairs per user (running = open-ended`
- `Bash: cd /workspace/suntek/tasktrack/server && cat > /tmp/tt/proto.mts <<'EOF'
const { z } = await import("zod");
const { parseBody } = await import("/workspace/suntek/tasktrack/server/src/lib/validate.ts");
for (const key of ["toString", "constructor", "__proto__", "hasOwnProperty"]) {
  try { parseBody(z.strictObject({ a: z.string() }), { body: JSON.parse('{"a":"x","${key}":1}') } as never); }
 `
- `Bash: cd /workspace/suntek/tasktrack/server && sed -i 's#await import("zod")#await import("/workspace/suntek/tasktrack/node_modules/zod/index.js")#' /tmp/tt/proto.mts && DATABASE_URL=x npx tsx /tmp/tt/proto.mts`
- `Bash: cd /workspace/suntek/tasktrack/server/src && python3 - <<'EOF'
p='lib/errors.ts'; s=open(p).read()
s=s.replace('''export type FieldErrors = Record<string, string[]>;''','''export type FieldErrors = Record<string, string[]>;

/**
 * Field-error map with no prototype. Keys come from client input (e.g. unknown field`
- `Bash: cd /workspace/suntek/tasktrack/server && npx prisma migrate dev --create-only --name time_logs_no_overlap 2>&1 | grep -E "created|Error|No changes"; ls prisma/migrations/`
- `Bash: cat > prisma/migrations/20261204071655_time_logs_no_overlap/migration.sql <<'EOF'
-- Hand-written: a user's time entries must never overlap, including the running one.
--
-- Each entry is the half-open range [start_time, end_time). A running entry has
-- end_time NULL, which tstzrange treats as unbounded, so it blocks anything after its
-- start. Half-open bounds let back-to-back entries tou`
- `Bash: cd /workspace/suntek/tasktrack/server/src && cat > lib/dbErrors.ts <<'EOF'
import { Prisma } from "../generated/prisma/client.js";

/*
 * Recognising specific Postgres constraint failures. Prisma's own codes for these vary
 * (P2002 for unique; exclusion violations arrive as P2039 via the driver adapter), so`
- `Bash: cd /workspace/suntek/tasktrack/server/src && python3 - <<'EOF'
p='modules/auth/auth.service.ts'; s=open(p).read()
s=s.replace('import { Prisma } from "../../generated/prisma/client.js";\n','')
s=s.replace('import { ConflictError, UnauthorizedError } from "../../lib/errors.js";','import { isUniqueViolation } from "../../lib/dbErrors.js";\nimport { ConflictError, UnauthorizedError } from "../.`
- `Bash: cd /workspace/suntek/tasktrack/server/src && python3 - <<'EOF'
p='lib/timezone.ts'; s=open(p).read()
old=s[s.index('const formatters = new Map<string, Intl.DateTimeFormat>();'):s.index('/** True if the runtime recognises the zone. */')]
new='''/**
 * Formatters keyed by canonical zone name only ("asia/kolkata", "Asia/Kolkata" and
 * "Asia/Calcutta" share one entry), so client-supplied spelli`
- `Bash: cd /workspace/suntek/tasktrack && npm i -D -w server vitest@^5.1.2 supertest@^7.3.2 @types/supertest@^7.2.1 2>&1 | tail -1; npm install-scripts ls 2>&1 | head -3; node -e 'console.log(require("/workspace/suntek/tasktrack/node_modules/vitest/package.json").version)'; grep -o '"fileParallelism\|"globalSetup\|fileParallelism' node_modules/vitest/dist/*.d.ts 2>/dev/null | sort -u | head`
- `Bash: cd /workspace/suntek/tasktrack/node_modules/vitest && grep -rl "fileParallelism" dist/*.d.ts dist/chunks/*.d.ts 2>/dev/null | head -3; grep -rh "fileParallelism?:\|globalSetup?:\|setupFiles?:\|toFake?:" dist 2>/dev/null | head -5; ls dist | head -30`
> Vitest 5 has the options I need: `fileParallelism`, `globalSetup`, `setupFiles`, and fake timers limited to `Date`. Writing the config, global setup and helpers:

- `Bash: cd /workspace/suntek/tasktrack/server && mkdir -p test && cat > test/testEnv.ts <<'EOF'
/*
 * Test configuration shared by vitest.config.ts (environment for test workers) and the
 * global setup (database creation/migration). Override with TEST_DATABASE_URL.
 */
export const TEST_DATABASE_URL =`
> Now the test files, starting with auth (flows, cookie flags including `Secure` in production, logout and session invalidation, the origin check) and input validation:

- `Bash: cd /workspace/suntek/tasktrack/server/test && cat > auth.test.ts <<'EOF'
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "../src/db/prisma.js";
import { app, as, createUser, ORIGIN, parseSetCookie, PASSWORD, resetDb } from "./helpers.js";
`
> Running these first two files to shake out the harness before writing the rest:

- `Bash: cd /workspace/suntek/tasktrack/server && timeout 300 npx vitest run test/auth.test.ts test/rateLimit.test.ts 2>&1 | tail -40`
> All 33 pass on the first run. Next: cross-user ownership (every task, timer and time-log route), the timer rules and race, and time-log edits including overlap and concurrent edits.

- `Bash: cd /workspace/suntek/tasktrack/server/test && cat > ownership.test.ts <<'EOF'
import { randomUUID } from "node:crypto";
import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../src/db/prisma.js";
import { app, as, createTask, createUser, insertLog, resetDb, type TestUser } from "./helpers.js";`
- `Bash: cd /workspace/suntek/tasktrack/server/test && cat > summary.test.ts <<'EOF'
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as, createTask, createUser, insertLog, resetDb, type TestUser } from "./helpers.js";

/*
 * The clock is frozen (Date only; timers and I/O run normally) so "today" is fixed:`
- `Bash: python3 - <<'EOF'
p='test/summary.test.ts'; s=open(p).read()
s=s.replace('''    // 07:00Z is still "yesterday" in New York, so nothing was completed on its local today... 
    // ...except the instant falls on 2026-12-04 02:00 local: the same local day.
    expect((await daily("America/New_York")).tasksCompleted).toHaveLength(1);''','''    // 07:00Z is 02:00 on 4 December in New York: the sa`
- `Bash: python3 - <<'EOF'
p='src/config/env.ts'; s=open(p).read()
s=s.replace('''    : ({ success: false, fieldErrors: z.flattenError(result.error).fieldErrors } as const);''','''    : ({
        success: false,
        // Widened: issues added in the transform step (e.g. AI_BASE_URL) aren't in the inferred keys.
        fieldErrors: z.flattenError(result.error).fieldErrors as Record<string, string[`
- `Bash: python3 - <<'EOF'
p='test/summary.test.ts'; s=open(p).read()
old=s[s.index('  it("a timer started after the captured \'now\' never subtracts time"'):s.index('describe("entries ending after now"')]
new='''  it("a timer started after the captured 'now' never subtracts time", async () => {
    const task = await createTask(user, "Mixed");
    await insertLog(user, task.id, "2026-12-04T05:00:00Z`
- `Bash: cd /workspace/suntek/tasktrack && DEV=postgresql://tasktrack:tasktrack@127.0.0.1:5432/tasktrack
before=$(psql -X -tA $DEV -c "select (select count(*) from users)||' users, '||(select count(*) from tasks)||' tasks, '||(select count(*) from time_logs)||' time logs'")
pgrep -fa "tsx watch|vite" | grep -v pgrep || echo "(no dev server running)"
npm test 2>&1 | tail -30
echo "dev database before:`
- `Bash: cd /workspace/suntek/tasktrack/server && npx vitest run --reporter=verbose 2>&1 | grep -E "^ +[✓×]" | sed -E 's/^ +[✓×] //' | awk -F' > ' '{print $1}' | sort | uniq -c`
> All six fixes are in, and the new server suite passes: **123 of 123 tests in 8 files**. The typecheck is clean across server source, server tests and client. No git commands were run.
> 
> ```
>  Test Files  8 passed (8)
>       Tests  123 passed (123)
>    Duration  29.70s
> ```
> 
> | File | Tests | Covers |
> |---|---|---|
> | `auth.test.ts` | 29 | Signup, login and `/me`; cookie flags (`HttpOnly`, `SameSite=Lax`, `Path`, expiry, and `Secure` under production); identical 401 for wrong password and unknown email; the 72-byte cap; session rotation; logout deletes the session row; expired and forged cookies; origin check (evil origin, `null`, lookalikes, bad Referer, allowed origin, no header, safe methods); CORS; `toString`/`constructor`/`__proto__` give 400 |
> | `ownership.test.ts` | 22 | User B gets 404 on all 9 task, timer and time-log routes against both A's stopped and running entries. Each response matches the one for a nonexistent ID, and A's data is unchanged afterwards. All 14 protected routes return 401 without a session |
> | `timer.test.ts` | 11 | Server-stamped times with an exact 90 s duration (clock frozen); client timestamps rejected; Pending moves to In Progress; 409s with the running entry; completing stops the timer; races (8 parallel starts ×3 rounds, same-task starts, and a blocked insert held open in `psql`) |
> | `timeLogs.test.ts` | 18 | Edit validation; running entries can't be edited; overlap gives 409 naming the conflicting entry; the running timer is open-ended; back-to-back entries allowed; overlap is per user; the database itself rejects overlaps; concurrent edits to opposite bounds both apply |
> | `summary.test.ts` | 14 | Midnight crossing in UTC, Kolkata (also as `Asia/Calcutta` and `asia/kolkata`) and New York; Berlin's 23-hour DST day; running timers count to now; a timer starting after "now", and an end after "now", don't distort totals; daily and weekly totals agree |
> | `suggestion.test.ts` | 16 | Against a local HTTP mock of the provider: valid reply, fenced JSON, 403, 500, HTML, bad envelope, prose, extra key, over-long or wrong-typed output, and timeout all fall back. The key is sent only as the bearer header and never appears in responses or logs; user text goes in as JSON data; per-user 10/min limit |
> | `rateLimit.test.ts` | 4 | Malformed requests don't lock an account; 5 failed logins give 429 before any bcrypt work (timed); other accounts are unaffected; the per-IP cap is exactly 20 |
> | `unit.test.ts` | 9 | Production refuses a non-https `AI_BASE_URL`; the timezone cache stays at one entry across 300 spellings and stays bounded across all zones; null-prototype field errors |
> 
> ## How the tests work
> - **Run them:** `npm test` from the root. The dev server doesn't need to be running.
> - **Database:** they use a separate `tasktrack_test` database, created and migrated automatically (override with `TEST_DATABASE_URL`).
>   - They refuse to run against any database whose name doesn't end in `_test`.
>   - `.env` is never loaded under test.
>   - The dev database still had 30 users, 27 tasks and 19 time logs after the run, as before.
> - **Isolation:** files run one after another and reset their own tables. Summary and timer tests freeze only the `Date` clock.
> - **AI provider:** mocked by a real local HTTP server on port 47231 (change with `TEST_AI_PORT`).
> 
> ## The fixes
> 1. **`toString` 500:** reproduced first: `toString`, `constructor`, `__proto__` and `hasOwnProperty` all threw. Field errors are now built on a null-prototype object.
> 2. **Overlapping entries:**
>    - **Constraint:** a new migration adds `time_logs_no_overlap`, an exclusion constraint per user using `btree_gist`. A running entry counts as open-ended, and back-to-back entries are allowed. The dev database had no existing overlaps, so it applied cleanly.
>    - **Conflict response:** an overlap returns 409 `TIME_LOG_OVERLAP`, with the conflicting entry in `details`.
>    - **Locking:** edits now lock the row and validate inside the transaction.
>    - **Concurrent starts:** whichever constraint Postgres hits first, the start path still returns the right 409.
> 3. **Summary arithmetic:** windows are clamped to "now", only positive overlaps are summed, and totals are summed in milliseconds and floored once. Daily and weekly now report the same total for the same day.
> 4. **Timezone cache:** keyed only by the canonical zone name and capped at 512 entries.
> 5. **AI over plain HTTP:** production refuses to start if `AI_BASE_URL` isn't https.
> 
> ## Checking that the tests catch regressions
> I reverted each fix in turn and confirmed at least one test fails.
> - **Redundant guards:** dropping the clamp-to-now or the positive-overlap filter on its own wasn't caught, because the window has overlapping guards that cover for each other. I added a test for an end time recorded after "now" (the clamp's own case), and confirmed that removing the redundant guards together does fail.
> - **Task totals:** the clamp there was also masked, by a JavaScript `Math.max(0, …)`. I changed the test so a reduced total, not just a negative one, fails it.
> 
> ## Also changed
> - **Timeout setting:** a new `AI_TIMEOUT_MS` (default 8000) lets the timeout test run in 300 ms instead of 8 s.
> - **Env parsing:** `parseEnv()` is now a pure function, so the environment rules can be unit-tested.
> - **Typecheck:** it now includes the test files.
> - **Client:** no changes needed. The time-entry edit form already shows the new 409's message ("This would overlap your time entry on “X”…").


## My review of this step

Checked:
- Ran `npm run typecheck` (clean) and `npm test` myself: 8 files and 123 tests passed against the separate `tasktrack_test` database.
- With curl on the dev server: a body field named `toString` now returns 400 instead of 500. Editing a time log so it overlaps another of my entries returns 409 `TIME_LOG_OVERLAP` and names the conflicting entry.
- Read the new migration. It adds a btree_gist exclusion constraint per user on `tstzrange(start, coalesce(end, 'infinity'))`.

Accepted. Astra reviewed this step's staged diff before I committed (review linked). Real findings I'm carrying into a later prompt:
- The test helper's TRUNCATE doesn't itself check which database it is connected to. If Vitest is run from the repo root, it could hit the dev database.
- Two concurrent edits that both move into the same gap can deadlock and surface as 500 rather than 409.
- The 409 lookup can name the wrong conflicting entry in an edge case.
- The rate-limit test depends on timing.
Skipped the "existing overlaps block the migration" finding: the only database with data is my local dev one, which had no overlaps, and production starts empty.

I also passed Claude the client review from Astra (linked under step 04), which I verified by reading the code. Logout cleared state even on failure, and the edit dialog sent the unchanged status, which could reopen a task.

Second-opinion review: [reviews/05-astra.md](reviews/05-astra.md)
Client review used for the next prompt: [reviews/05-astra-client.md](reviews/05-astra-client.md)
