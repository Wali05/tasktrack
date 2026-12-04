# 04 — Frontend and two review fixes

Model: claude-opus-5-5 (effort: medium) · Claude Code session `34fdfa84-ee39-4504-b0a8-1b8f09215d84`

## Prompt (verbatim)

```text
I ran my own two-user curl pass against this, and it all holds: cross-user access returns 404 everywhere, double start returns 409, durations are correct, and the summary splits the day properly. The provider route returns 403, so the fallback is what users will actually see right now, and it degrades cleanly. Keeping 409 on start and the completed_at column.

Two backend fixes from review first. The per-email login limiter counts 400 validation failures against the account, so five malformed requests lock out the real owner. Only failed credential checks (401) should count toward the per-email limit; the per-IP limit stays on all attempts. Second, the UTC pinning is passed as the pg options string, which gets silently replaced if the connection URL carries its own options parameter. Neon URLs can do that. Set the session time zone on every new pool connection instead, so it can't be overridden by the URL.

Then build the frontend. It's an authenticated single-page app with login and signup screens, protected routes that redirect to login when /me returns 401, and logout. Use TanStack Query for server state and React Router for routing; beyond that, keep dependencies minimal. Never render user content as HTML. The main screen is the task list with status filters and a create flow: the user types a natural-language task, can ask for an AI suggestion, sees the suggested title and description as editable fields (with a subtle note when the AI wasn't used), and then saves. Tasks can be edited inline or in a dialog, have their status changed, and be deleted with a confirmation.

Each task has a start/stop control and shows its total tracked time. The live elapsed time for the running timer is derived from the server's startTime and the current clock, re-rendered every second; there's no client-side counter that accumulates ticks, so it stays correct across tab switches, sleep and refresh. Restore the running timer from the current-timer endpoint on load. When the user starts a timer while another is running, use the 409 payload to offer "stop X and start this one" instead of showing a generic error. A task's detail view lists its time logs with durations and lets the user edit or delete stopped entries, showing the server's validation messages.

The summary page shows today's figures for the browser's timezone: total time, tasks worked on with time per task, completed today, and still open. It also has a simple seven-day bar chart from the weekly endpoint. Build the chart with plain SVG or divs rather than a charting library.

The UI should look clean and professional, work well on mobile and desktop, and have proper loading, empty and error states. Use accessible form labels and keyboard-friendly controls. No git commands. When you're done, run the typecheck and production build, and walk the main flows against the running API.
```

## Claude's final reply (verbatim)

The frontend is built, and both backend fixes are done and verified. The typecheck is clean and the production build succeeds (343 kB of JS, 106 kB gzipped). A 22-step headless-Chrome walkthrough against the running API passed, plus a second pass for the AI suggestion path. No git commands were run.

## Backend fixes
- **Login limiter:** the per-email limit now counts only failed credential checks (401). Six malformed requests left the owner able to sign in; five wrong passwords locked the account; the per-IP limit still counts every attempt.
- **UTC pinning:** the timezone is now set by `pg-pool`'s `onConnect` hook, which runs on each new connection before it's handed out. If the `SET` ever fails, that connection is closed and the query errors loudly rather than writing shifted times. I tested a URL that carries its own `options=` (`TimeZone=Asia/Kolkata` plus a `search_path`): all 5 connections came out UTC and the URL's `search_path` was kept.

  My first version used the pool's `connect` event, but `pg` warned that relies on behaviour removed in `pg@9`, so I switched. `pg` is now a direct server dependency.

**One caveat for Neon:** a per-session `SET` isn't guaranteed to stick on Neon's pooled (PgBouncer transaction-mode) URLs, because connections are shared between clients. Either use the direct URL, or also run `ALTER ROLE <app_role> SET timezone = 'UTC'` once.

**Small API addition:** tasks now include `stoppedSeconds` (time from finished entries only). The UI computes a live total as `stoppedSeconds + (now − startTime)`, so nothing accumulates ticks.

## Frontend
New dependencies are only TanStack Query and React Router.
- **Auth:** login and signup show field errors from the server. Protected routes redirect to login and return you to where you were headed. Any 401, such as an expired session, sends you to login, and the cache is cleared on login and logout.
- **Tasks:** status filters are kept in the URL. The create flow:
  - Type a task, optionally ask for a suggestion, edit the title and description, then save.
  - When the AI wasn't used, a subtle note says so.
  - Ctrl/⌘+Enter saves.

  Each task has edit (dialog), inline status change, and delete with confirmation.
- **Timer:**
  - A running bar on every page is restored from `/timer/current` on load and on window focus.
  - Live times are recomputed from `startTime` and the clock every second, so they stay correct after a background tab, sleep or refresh.
  - A 409 when starting opens "Stop X and start Y?".
- **Task detail:** time entries with durations. Stopped entries can be edited (the server's validation messages appear under the fields) or deleted with confirmation; running entries can't.
- **Summary:** today's figures for the browser's timezone, per-task bars, completed today, still open, and a 7-day chart built from plain divs.
- **Safety and accessibility:** no `dangerouslySetInnerHTML` anywhere, and a task titled `<img onerror=…>` showed as plain text. Every control has a label, dialogs use the native `<dialog>` element (focus trap, Esc), there's a skip link, and the tab order is sensible. No horizontal overflow at 375 px.

## What the walkthrough caught and I fixed
- **Ambiguous labels:** the time-entry fields "Start" and "End" clashed with the "Start timer" button for screen readers. They're now "Start time" and "End time".
- **Timezone name:** Chrome reports India as `Asia/Calcutta`; the summary now shows "India Standard Time".
- **Toasts:** they stacked over content during rapid actions. Now at most two are shown, and success toasts last 3 seconds.

## Things to know
- **Clock skew:** live timers use the browser clock against the server's `startTime`, so a device clock that is off shifts the display by that amount. Saved durations are always server-stamped.
- **Vercel:** besides the `/api` rewrite, you'll need a fallback rewrite to `/index.html` so deep links like `/tasks/:id` and `/summary` load the app.
- **Test data:** the walkthrough users and tasks are left in the local database. `playwright-core` was installed in `/tmp/pw` only, not in the repo.

To run it: `npm install`, `npm run db:migrate`, `npm run dev`, then open http://localhost:5173.


## Working trace

Intermediate messages and the commands/edits Claude ran while working, in order. Long commands are cut to their first lines; the full stream is in `raw/`.

> Starting with the two backend fixes, then the frontend.

- `Bash: npm ls pg --all 2>/dev/null | head -5; for p in pg @types/pg @tanstack/react-query react-router; do echo "$p $(npm view $p version)"; done; which chromium chromium-browser google-chrome 2>/dev/null; ls ~/.cache/ms-playwright 2>/dev/null; python3 -c "import playwright; print('py playwright ok')" 2>&1 | tail -1`
> Chrome is installed, so I can drive the real UI headlessly later for the walkthrough. Backend fix 1, the per-email login limiter:

- `Bash: cd /workspace/suntek/tasktrack/server/src && python3 - <<'EOF'
p='middleware/rateLimit.ts'
s=open(p).read()
old_doc=''' *   - per normalised email: caps attempts against one account from many IPs.
 *     For login only failed attempts count, so a user who signs in successfully
 *     doesn't use up their own budget.'''`
> Backend fix 2: set the timezone on every new pool connection. First checking what the adapter's constructor accepts:

- `Bash: cd /workspace/suntek/tasktrack && grep -n "constructor" node_modules/@prisma/adapter-pg/dist/index.d.ts | head -5; grep -n "class PrismaPgAdapterFactory\|declare class PrismaPg" -A8 node_modules/@prisma/adapter-pg/dist/index.d.ts | head -20`
> The adapter accepts an existing `pg.Pool`, so I'll create the pool myself and add a `connect` hook. Because Prisma doesn't own an external pool, shutdown has to end the pool explicitly.

- `Bash: npm i -w server pg@^8.23.1 2>&1 | tail -1 && npm i -D -w server @types/pg@^8.23.1 2>&1 | tail -1
cat > server/src/db/prisma.ts <<'EOF'
import { PrismaPg } from "@prisma/adapter-pg";
import pg from "pg";
import { PrismaClient, type Prisma } from "../generated/prisma/client.js";
import { env } from "../config/env.js";`
- `Bash: cd /workspace/suntek/tasktrack && grep -n "client.connect\|this.Client\|new this.Client" node_modules/pg-pool/index.js | head; grep -n "Client?:" node_modules/@types/pg/index.d.ts; grep -n "connect(" node_modules/@types/pg/index.d.ts | head -6`
> `pg-pool` calls `client.connect(callback)`. Checking what it does when that callback reports an error, so a failed `SET` can't leave a connection open:

- `Bash: sed -n 262,290p /workspace/suntek/tasktrack/node_modules/pg-pool/index.js`
> This `pg-pool` version has an `onConnect` option that is *awaited* before the client is handed out. That's the supported hook, so no subclass is needed. Checking how it handles a rejection:

- `Bash: sed -n 290,312p /workspace/suntek/tasktrack/node_modules/pg-pool/index.js; grep -n "onConnect" /workspace/suntek/tasktrack/node_modules/@types/pg/index.d.ts /workspace/suntek/tasktrack/node_modules/pg-pool/index.d.ts 2>/dev/null`
> The rejection path is exactly right: the client is ended and the error goes to whoever requested the connection, so a failed `SET` fails loudly. Switching to `onConnect`:

- `Bash: cd /workspace/suntek/tasktrack/server && python3 - <<'EOF'
p='src/db/prisma.ts'
s=open(p).read()
old=s[s.index('export const pool = new pg.Pool'):s.index('// An idle client erroring')]
new='''export const pool = new pg.Pool({
  connectionString: env.DATABASE_URL,`
- `Bash: cd /workspace/suntek/tasktrack && npm i -w client @tanstack/react-query@^5.108.4 react-router@^8.5.3 2>&1 | tail -1; node -e 'const r=require("/workspace/suntek/tasktrack/node_modules/react-router"); console.log(["BrowserRouter","Routes","Route","Navigate","Link","NavLink","Outlet","useNavigate","useLocation","useParams","useSearchParams"].map(k=>k+":"+(typeof r[k])).join(" "))' 2>&1 | tail `
- `Bash: cd /workspace/suntek/tasktrack/client && cat > /tmp/tt/rr.mjs <<'EOF'
const r = await import("react-router");
console.log(["BrowserRouter","Routes","Route","Navigate","Link","NavLink","Outlet","useNavigate","useLocation","useParams","useSearchParams","createBrowserRouter","RouterProvider"].map(k=>k+":"+(typeof r[k])).join(" "));
EOF
cp /tmp/tt/rr.mjs ./rr-check.mjs && node rr-check.mjs; rm r`
- `Bash: cd /workspace/suntek/tasktrack/server/src && python3 - <<'EOF'
p='repositories/task.repository.ts'
s=open(p).read()
old=s[s.index('  /** Total tracked whole seconds'):s.index('};\n', s.index('  /** Total tracked whole seconds'))]
new='''  /**
   * Tracked whole seconds per task: 'total' counts a running entry up to 'now',`
> Server typechecks with the new field. Writing the frontend foundation now: types, formatting, the shared one-second clock, the query client with global 401 handling, and the API hooks.

- `Bash: cd /workspace/suntek/tasktrack/client/src && mkdir -p api hooks components/ui pages timer && rm -f App.tsx && cat > lib/types.ts <<'EOF'
/* Mirrors the API's JSON responses. Dates arrive as ISO 8601 strings. */

export type TaskStatus = "PENDING" | "IN_PROGRESS" | "COMPLETED";

export const TASK_STATUSES: readonly TaskStatus[] = ["PENDING", "IN_PROGRESS", "COMPLETED"];`
> Now the UI primitives: button, form fields with labels and errors, the native-`<dialog>` modal, confirm dialog, loading/empty/error states, toasts, the status badge, and the live-duration component.

- `Bash: python3 - <<'EOF'
p='lib/format.ts'
s=open(p).read()
start=s.index('/** A YYYY-MM-DD calendar date')
end=s.index('/** ISO instant → value')
s=s[:start]+'''/** A YYYY-MM-DD calendar date, formatted without any time-zone shift. */`
- `Bash: cd /workspace/suntek/tasktrack/client/src && python3 - <<'EOF'
p='api/timer.ts'
s=open(p).read()
s=s.replace('''  queryClient.setQueryData<RunningTimer | null>(queryKeys.currentTimer, {
    ...timeLog,
    task: { id: task.id, title: task.title, status: taskStatus },`
> Now the auth pages and the task-list pieces: the create flow with AI suggestion, the task card, and the edit and delete dialogs.

- `Bash: cd /workspace/suntek/tasktrack/client/src && cat >> lib/api.ts <<'EOF'

/** Field errors from a 400 response, keyed by field name ("_root" for form-level). */
export function fieldErrorsOf(error: unknown): Record<string, string[]> {
  return error instanceof ApiError && error.status === 400 && error.fields ? error.fields : {};
}`
> Now the pages: task list with filters, task detail with time-log editing, and the summary with the weekly chart.

- `Bash: cd /workspace/suntek/tasktrack/client/src && sed -i '/eslint-disable-next-line/d' components/TaskDialogs.tsx && cat > pages/TasksPage.tsx <<'EOF'
import { useSearchParams } from "react-router";
import { useTasks } from "../api/tasks.ts";
import { CreateTaskPanel } from "../components/CreateTaskPanel.tsx";
import { TaskCard } from "../components/TaskCard.tsx";
import { focusRing } from "../co`
> The client typechecks. Starting the stack to verify the login-limiter fix with curl before the browser walkthrough:

- `Bash: cd /workspace/suntek/tasktrack && (npm run dev > /tmp/dev.log 2>&1 &); for i in $(seq 1 40); do curl -sf localhost:5173/api/health >/dev/null && break; sleep 0.5; done
cd /tmp/tt && . ./lib.sh; rm -f L; EL="lim$RANDOM@example.com"; code L POST /auth/signup "{\"email\":\"$EL\",\"name\":\"Lim\",\"password\":\"correct horse\"}"
s "6 malformed login requests for the account (400s): must NOT coun`
- `Bash: cd /tmp/tt && . ./lib.sh; echo "21st attempt from this IP: $(code X POST /auth/login '{"email":"x@example.com","password":"x"}')  · 21st as malformed: $(code X POST /auth/login '{"email":1}')"`
- `Bash: touch /workspace/suntek/tasktrack/server/src/app.ts; mkdir -p /tmp/pw && cd /tmp/pw && (test -f package.json || npm init -y >/dev/null) && npm i playwright-core@latest --no-audit --no-fund 2>&1 | tail -1; sleep 2; curl -s -o /dev/null -w 'api %{http_code}\n' localhost:5173/api/health`
> Writing the walkthrough. It selects elements by role and label, so a missing accessible name fails the run:

- `Bash: mkdir -p /tmp/pw/shots && cat > /tmp/pw/walk.mjs <<'EOF'
import { chromium } from "playwright-core";
const BASE = "http://localhost:5173";
const shot = (page, name) => page.screenshot({ path: '/tmp/pw/shots/${name}.png', fullPage: true });
const log = (...a) => console.log("✓", ...a);
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });`
> The first 11 steps pass. The failure is my selector: "All" also matched "Show all tasks". I'm fixing that and simplifying how the script builds an end time earlier than the start:

- `Bash: cd /tmp/pw && python3 - <<'EOF'
p='walk.mjs'; s=open(p).read()
s=s.replace('''await page.getByRole("button", { name: "All" }).click();''','''await page.getByRole("button", { name: "All", exact: true }).click();''')
s=s.replace('''await page.getByRole("button", { name: "Completed" }).click();''','''await page.getByRole("button", { name: "Completed", exact: true }).click();''')
old=s[s.index('`
- `Bash: cd /workspace/suntek/tasktrack/client/src && sed -i 's/<TextField label="Start" type="datetime-local"/<TextField label="Start time" type="datetime-local"/; s/<TextField label="End" type="datetime-local"/<TextField label="End time" type="datetime-local"/' components/TimeLogList.tsx && grep -c 'label="Start time"\|label="End time"' components/TimeLogList.tsx
cd /tmp/pw && python3 - <<'EOF'
p='`
- `Bash: cd /tmp/pw && sed -i 's/page.getByLabel("End time")/page.getByLabel("End time", { exact: true })/; s/page.getByLabel("Start time")/page.getByLabel("Start time", { exact: true })/' walk.mjs && timeout 150 node walk.mjs 2>&1 | tail -30`
- `Read: /tmp/pw/shots/04-running.png`
- `Read: /tmp/pw/shots/08-summary.png`
- `Read: /tmp/pw/shots/09-mobile-tasks.png`
- `Read: /tmp/pw/shots/07-detail.png`
- `Read: /tmp/pw/shots/05-switch.png`
- `Bash: cd /workspace/suntek/tasktrack/client/src && cat >> lib/format.ts <<'EOF'

/**
 * Human name for a zone ("India Standard Time", "Central European Time"), falling back to
 * the IANA id. Browsers may report legacy ids such as "Asia/Calcutta"; this hides that.
 */`
> The summary-page edit didn't apply (no match for `timeZoneLabel(timezone)`). Checking the exact source text:

- `Bash: cd /workspace/suntek/tasktrack/client/src && grep -n "timezone}\|timeZoneLabel" pages/SummaryPage.tsx`
> The earlier heredoc wrote a literal non-breaking space rather than the `\u00a0` escape. Matching on the line instead:

- `Bash: python3 - <<'EOF'
import re
p='pages/SummaryPage.tsx'; s=open(p).read()
s,n=re.subn(r'\{daily\.data \? formatCalendarDate\(daily\.data\.date\) : "[^"]*"\} · \{timezone\}',
  '{daily.data ? formatCalendarDate(daily.data.date) : "\\\\u00a0"} ·{" "}\n          <span title={timezone}>{timeZoneLabel(timezone)}</span>', s)
print("replaced", n); open(p,'w').write(s)`
- `Bash: (node /tmp/tt/mock.mjs > /tmp/tt/mock.log 2>&1 &)
cd /workspace/suntek/tasktrack/server && (PORT=4200 CLIENT_ORIGINS=http://localhost:5174 AI_BASE_URL=http://127.0.0.1:4300/v1 AI_API_KEY=sk-test-SECRET-abc123 AI_MODEL=test-model exec npx tsx src/index.ts > /tmp/tt/api4200.log 2>&1 &)
cd /workspace/suntek/tasktrack/client && (API_PROXY_TARGET=http://localhost:4200 exec npx vite --port 5174 --`
- `Bash: cat /tmp/tt/vite5174.log | tail -5; tail -3 /tmp/tt/api4200.log; ss -ltnp 2>/dev/null | grep -E "5174|4200|4300"`
- `Bash: head -12 /tmp/tt/vite5174.log`
> Vite 8 refuses to run a second dev server for the same project unless told to. Starting it with `--bypass-lock`:

- `Bash: cd /workspace/suntek/tasktrack/client && (API_PROXY_TARGET=http://localhost:4200 exec npx vite --port 5174 --strictPort --bypass-lock > /tmp/tt/vite5174.log 2>&1 &)
for i in $(seq 1 40); do curl -sf localhost:5174/api/health >/dev/null && break; sleep 0.5; done; curl -s -o /dev/null -w '5174 proxy → 4200: %{http_code}\n' localhost:5174/api/health
cd /tmp/pw && timeout 120 node walk2.mjs 2>&1`
- `Bash: cat > /tmp/pw/skip.mjs <<'EOF'
import { chromium } from "playwright-core";
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const page = await (await browser.newContext()).newPage();
await page.goto("http://localhost:5174/signup");
await page.getByLabel("Name").fill("Kay"); await page.getByLabel("Email").fill('skip${Date.now()}@exam`
- `Bash: cat > /tmp/pw/skip2.mjs <<'EOF'
import { chromium } from "playwright-core";
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const page = await (await browser.newContext()).newPage();
await page.goto("http://localhost:5174/login");
await page.keyboard.press("Tab");`
- `Read: /tmp/pw/shots/12-mobile-tasks-settled.png`
- `Read: /tmp/pw/shots/13-desktop-summary-settled.png`
- `Bash: for p in $(ps -eo pid,args | awk '/node \/tmp\/tt\/mock\.mjs/ {print $1}'); do kill $p; done
for p in $(ps -eo pid,args | awk '/vite --port 5174/ && !/awk/ {print $1}'); do kill $p; done
for p in $(ps -eo pid,args | awk '/tsx src\/index\.ts$/ && !/watch/ && !/awk/ {print $1}'); do kill -TERM $p; done
for p in $(ps -eo pid,args | awk '/node .*concurrently/ && !/awk/ {print $1}'); do kill $p; `
> The frontend is built, and both backend fixes are done and verified. The typecheck is clean and the production build succeeds (343 kB of JS, 106 kB gzipped). A 22-step headless-Chrome walkthrough against the running API passed, plus a second pass for the AI suggestion path. No git commands were run.
> 
> ## Backend fixes
> - **Login limiter:** the per-email limit now counts only failed credential checks (401). Six malformed requests left the owner able to sign in; five wrong passwords locked the account; the per-IP limit still counts every attempt.
> - **UTC pinning:** the timezone is now set by `pg-pool`'s `onConnect` hook, which runs on each new connection before it's handed out. If the `SET` ever fails, that connection is closed and the query errors loudly rather than writing shifted times. I tested a URL that carries its own `options=` (`TimeZone=Asia/Kolkata` plus a `search_path`): all 5 connections came out UTC and the URL's `search_path` was kept.
> 
>   My first version used the pool's `connect` event, but `pg` warned that relies on behaviour removed in `pg@9`, so I switched. `pg` is now a direct server dependency.
> 
> **One caveat for Neon:** a per-session `SET` isn't guaranteed to stick on Neon's pooled (PgBouncer transaction-mode) URLs, because connections are shared between clients. Either use the direct URL, or also run `ALTER ROLE <app_role> SET timezone = 'UTC'` once.
> 
> **Small API addition:** tasks now include `stoppedSeconds` (time from finished entries only). The UI computes a live total as `stoppedSeconds + (now − startTime)`, so nothing accumulates ticks.
> 
> ## Frontend
> New dependencies are only TanStack Query and React Router.
> - **Auth:** login and signup show field errors from the server. Protected routes redirect to login and return you to where you were headed. Any 401, such as an expired session, sends you to login, and the cache is cleared on login and logout.
> - **Tasks:** status filters are kept in the URL. The create flow:
>   - Type a task, optionally ask for a suggestion, edit the title and description, then save.
>   - When the AI wasn't used, a subtle note says so.
>   - Ctrl/⌘+Enter saves.
> 
>   Each task has edit (dialog), inline status change, and delete with confirmation.
> - **Timer:**
>   - A running bar on every page is restored from `/timer/current` on load and on window focus.
>   - Live times are recomputed from `startTime` and the clock every second, so they stay correct after a background tab, sleep or refresh.
>   - A 409 when starting opens "Stop X and start Y?".
> - **Task detail:** time entries with durations. Stopped entries can be edited (the server's validation messages appear under the fields) or deleted with confirmation; running entries can't.
> - **Summary:** today's figures for the browser's timezone, per-task bars, completed today, still open, and a 7-day chart built from plain divs.
> - **Safety and accessibility:** no `dangerouslySetInnerHTML` anywhere, and a task titled `<img onerror=…>` showed as plain text. Every control has a label, dialogs use the native `<dialog>` element (focus trap, Esc), there's a skip link, and the tab order is sensible. No horizontal overflow at 375 px.
> 
> ## What the walkthrough caught and I fixed
> - **Ambiguous labels:** the time-entry fields "Start" and "End" clashed with the "Start timer" button for screen readers. They're now "Start time" and "End time".
> - **Timezone name:** Chrome reports India as `Asia/Calcutta`; the summary now shows "India Standard Time".
> - **Toasts:** they stacked over content during rapid actions. Now at most two are shown, and success toasts last 3 seconds.
> 
> ## Things to know
> - **Clock skew:** live timers use the browser clock against the server's `startTime`, so a device clock that is off shifts the display by that amount. Saved durations are always server-stamped.
> - **Vercel:** besides the `/api` rewrite, you'll need a fallback rewrite to `/index.html` so deep links like `/tasks/:id` and `/summary` load the app.
> - **Test data:** the walkthrough users and tasks are left in the local database. `playwright-core` was installed in `/tmp/pw` only, not in the repo.
> 
> To run it: `npm install`, `npm run db:migrate`, `npm run dev`, then open http://localhost:5173.


## My review of this step

Checked:
- Typecheck and production build both passed.
- Re-ran my two-user curl script. All ownership, timer and validation results were unchanged from step 3. The rate-limit fix and the UTC fix did not regress auth.
- Drove the UI myself in headless Chrome:
  - Sign up landed on the task list.
  - Creating three tasks through the suggestion flow worked; the fallback note showed, since the provider is returning 403.
  - Starting a timer showed the running bar and the live elapsed time counting.
  - Starting a second task opened the "Switch timers?" dialog built from the 409 payload.
  - The summary page showed today's total, per-task time, the open tasks and the 7-day bar chart.
- Screenshots were saved for the README.

Accepted. Astra's review of the step 3 backend (linked) found real issues. I confirmed the important ones:
- An unknown body field named `toString` returned 500. I reproduced this with curl; the field-error map was a plain `{}` object.
- Time-log edits can create overlapping entries that double-count in summaries. Claude had itself listed this as not prevented.
- The timezone formatter cache grows without bound for every case variant of a timezone name.
- A timer started during a summary query can produce a negative overlap.
- Daily and weekly totals round differently.
- Concurrent PATCHes on one log can overwrite each other.
- AI_BASE_URL accepts http:// in production.
These went into the next prompt. I skipped Astra's migration-backfill finding: that migration only ran against my local dev database, and a fresh deploy starts empty.

Second-opinion review: [reviews/04-astra.md](reviews/04-astra.md)
