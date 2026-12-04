# 02 — Review fixes, security hardening, CSRF trade-off

Model: claude-opus-5-5 (effort: medium) · Claude Code session `34fdfa84-ee39-4504-b0a8-1b8f09215d84`

## Prompt (verbatim)

```text
I reviewed the diff and tested the auth flow with curl. The session design is good, and keeping the one-running-timer rule as a partial unique index is the right call. A few things need fixing before we build on top of this.

The client package doesn't declare react or react-dom as dependencies; they only resolve because they get hoisted from elsewhere in the workspace, so a client-only install on Vercel would fail. Separately, the server postinstall runs prisma generate, and prisma.config.ts uses env("DATABASE_URL"), which throws when the variable is missing. I confirmed that generate fails without a .env. Generation must not need a database URL; only migrations and server startup should require one.

On security, I want the hardening done now rather than bolted on later. Add helmet, lock CORS to a configured client origin with credentials (in production the client is on Vercel and will proxy /api through a rewrite, but the server shouldn't depend on that), and rate-limit login and signup per IP and per normalized email so attempts are rejected with 429 before any bcrypt work happens. Login should apply the same 72-byte password limit as signup, because right now a registered 72-byte password still authenticates with any suffix appended. Signup should create the user and the first session in a single transaction, so a failed session insert can't leave behind an account that then blocks the retry with 409. Graceful shutdown should wait for server.close to finish draining before disconnecting Prisma, with a bounded timeout. Expired session rows also need to be pruned periodically, since nothing deletes them today.

On CSRF: SameSite=Lax covers most of it, but I want a defence in depth on state-changing requests. Before you implement anything, give me a short trade-off between an Origin/Referer allowlist check and a double-submit token for this setup, where the client is proxied same-origin in production. Then implement the one you recommend, and make sure logout is covered too. Also tell me briefly whether you think a 409 on duplicate signup is an acceptable enumeration risk for this app, given there's no email verification. Don't change it unless you have a strong reason.

Same rules as before: no git commands. Verify everything with curl, including the 429 and a cross-origin POST being rejected, and run the typecheck.
```

## Claude's final reply (verbatim)

The background task that just got stopped was the hung shutdown test from earlier. It never finished because my `pgrep` pattern matched the test script's own command line, so its wait loop could never end. That was a bug in the test script, not in the server.

It doesn't need re-running. The part it was meant to check had already worked before the loop got stuck: the server log showed "Shutdown timeout reached, closing remaining connections" and then "Shutdown complete". I also tested normal SIGTERM draining separately, and it passed. Everything in my last summary still stands.


## Working trace

Intermediate messages and the commands/edits Claude ran while working, in order. Long commands are cut to their first lines; the full stream is in `raw/`.

> **CSRF trade-off (recommendation first, then I'll implement it)**
> 
> - **Origin/Referer allowlist:** stateless, no client changes, no secret to manage. All current browsers send `Origin` on non-GET fetches and cross-origin form posts, so a forged request from another site always carries an origin we can reject. It also works the same in both deployments: the Vite proxy and a Vercel rewrite both pass the browser's `Origin` header through unchanged. Weaknesses: the allowlist has to include every real client origin (Vercel preview URLs need adding explicitly). And a request with neither header has to be allowed, because otherwise curl and server-to-server calls would break. Browsers don't omit both on a cross-site state-changing request, so that's an acceptable gap.
> - **Double-submit token:** works even if some proxy strips `Origin`. But it needs a cookie JavaScript can read next to the httpOnly one, a way to get the token to the client, and a header on every mutating call. To resist cookie injection from a sibling subdomain, the token has to be signed with HMAC and tied to the session. Login and signup have no session yet, so they need a separate pre-session token. That's noticeably more code and more ways to break, and it adds little on top of SameSite=Lax plus same-origin proxying.
> 
> **Recommendation: the Origin/Referer allowlist**, applied to every POST/PUT/PATCH/DELETE under `/api`. That includes logout, and login and signup too, which also blocks login CSRF. It uses the same `CLIENT_ORIGINS` list as CORS.
> 
> **409 on duplicate signup:** I think it's acceptable here. With no email verification, signup can't hide whether an account exists without breaking the flow: we sign the user in on success, so a fake "success" for an existing email would be obviously different. Per-IP and per-email rate limits keep bulk enumeration slow, and the duplicate path does the same bcrypt hash first, so timing doesn't leak either. I'd switch to a uniform "check your inbox" response once email verification exists. Leaving it unchanged.
> 
> Now implementing.

- `Bash: cat client/package.json; ls client/node_modules 2>/dev/null | head; for p in helmet cors @types/cors express-rate-limit; do echo "$p $(npm view $p version)"; done`
> Confirmed: `react` and `react-dom` are missing from the client manifest. Installing that fix plus the new server dependencies:

- `Bash: npm i -w client react@^19.3.1 react-dom@^19.3.1 2>&1 | tail -1; npm i -w server helmet@^8.3.0 cors@^2.8.6 express-rate-limit@^8.7.5 2>&1 | tail -1; npm i -D -w server @types/cors@^2.8.19 2>&1 | tail -1; grep -A3 '"dependencies"' client/package.json; grep -A10 '"dependencies"' server/package.json`
> Now the Prisma generate fix. Reproducing the failure first:

- `Bash: cd /workspace/suntek/tasktrack/server && mv .env /tmp/server.env && env -u DATABASE_URL npx prisma generate 2>&1 | tail -3`
- `Bash: cat > prisma.config.ts <<'EOF'
import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";

// Prisma 7 no longer auto-loads .env; use Node's built-in loader (no dotenv dependency).
if (existsSync(".env")) process.loadEnvFile(".env");`
- `Bash: cat > src/config/env.ts <<'EOF'
import { existsSync } from "node:fs";
import { z } from "zod";

// Load server/.env if present (Node's built-in loader; real env vars take precedence).
if (existsSync(".env")) process.loadEnvFile(".env");`
> Now the auth service with the signup transaction, rate limiting, the origin check, session cleanup, and graceful shutdown:

- `Bash: python3 - <<'EOF'
p='src/modules/auth/auth.service.ts'
s=open(p).read()
s=s.replace('import { env } from "../../config/env.js";','import { env } from "../../config/env.js";\nimport { withTransaction, type DbClient } from "../../db/prisma.js";')
s=s.replace('''async function issueSession(userId: string): Promise<IssuedSession> {
  const token = generateSessionToken();`
> Typecheck is clean on both packages. Starting the stack and testing the auth flow, the CSRF check, CORS, and helmet headers through the Vite proxy:

- `Bash: (npm run dev > /tmp/dev.log 2>&1 &) ; for i in $(seq 1 40); do curl -sf localhost:5173/api/health >/dev/null && break; sleep 0.5; done
cd /tmp && rm -f jar.txt; B=localhost:5173/api/auth; E="bob$RANDOM@example.com"; J='Content-Type: application/json'; O='Origin: http://localhost:5173'
s(){ echo; echo "### $1"; }
s "signup from allowed origin (201)"; curl -s -i -c jar.txt -H "$J" -H "$O" -d "`
> Auth flow, CSRF, CORS and helmet all behave as expected. Next, the rate limits. I'll check timing too, to show a 429 comes back before any bcrypt work:

- `Bash: grep -iE "warn|error|ERR_ERL" /tmp/dev.log | head -5; cd /tmp; B=localhost:5173/api/auth; J='Content-Type: application/json'; O='Origin: http://localhost:5173'
E=$(psql -X -tA postgresql://tasktrack:tasktrack@127.0.0.1:5432/tasktrack -c "select email from users where email like 'bob%' order by created_at desc limit 1")
echo "### login per-email: 5 failures allowed, then 429 (even with the ri`
- `Bash: touch server/src/app.ts; sleep 3; tail -2 /tmp/dev.log
DB=postgresql://tasktrack:tasktrack@127.0.0.1:5432/tasktrack; B=localhost:5173/api/auth; J='Content-Type: application/json'; O='Origin: http://localhost:5173'; G="dave$RANDOM@example.com"
psql -X -q $DB -c "CREATE FUNCTION tt_fail_session() RETURNS trigger LANGUAGE plpgsql AS \$\$BEGIN RAISE EXCEPTION 'simulated session insert failure'; `
- `Bash: cd /workspace/suntek/tasktrack/server && DB=postgresql://tasktrack:tasktrack@127.0.0.1:5432/tasktrack
UID1=$(psql -X -tA $DB -c "select id from users limit 1")
psql -X -q $DB -c "insert into sessions (id, token_hash, user_id, expires_at) values (gen_random_uuid(), 'expired-test-1', '$UID1', now() - interval '1 day'), (gen_random_uuid(), 'expired-test-2', '$UID1', now() - interval '1 minute')`
- `Bash: cat /tmp/s2.log; pkill -f "time.sleep(20)" ; DB=postgresql://tasktrack:tasktrack@127.0.0.1:5432/tasktrack
psql -X $DB -c "show timezone" -c "select now(), current_setting('TimeZone')" -c "select s.created_at, s.expires_at, s.expires_at - s.created_at as ttl from sessions s order by created_at desc limit 3"; date -u`
- `Bash: cd /workspace/suntek/tasktrack/server && cat > /tmp/tzcheck.ts <<'EOF'
import { prisma } from "/workspace/suntek/tasktrack/server/src/db/prisma.ts";
const js = new Date();
const rows = await prisma.$queryRaw<{ sent: Date; db_now: Date; tz: string }[]>'select ${js}::timestamptz as sent, now() as db_now, current_setting('TimeZone') as tz';
const r = rows[0]!;
console.log({ tz: r.tz, jsNow: js.`
- `Bash: cd /workspace/suntek/tasktrack/server && mv /tmp/tzcheck.ts /tmp/tzcheck.mts && npx tsx /tmp/tzcheck.mts`
- `Bash: python3 - <<'EOF'
p='src/db/prisma.ts'
s=open(p).read()
s=s.replace('''const adapter = new PrismaPg({ connectionString: env.DATABASE_URL });''','''// Pin the connection's session time zone to UTC. The pg driver adapter sends and
// parses timestamps without an offset, so with a non-UTC server/database TimeZone
// (e.g. Asia/Kolkata) every value written through Prisma would be shifted relativ`
> Prisma and Postgres now agree. Re-running the cleanup test, and checking that a Prisma-written session has the right timestamps:

- `Bash: DB=postgresql://tasktrack:tasktrack@127.0.0.1:5432/tasktrack
UID1=$(psql -X -tA $DB -c "select id from users limit 1")
psql -X -q $DB -c "delete from sessions where token_hash like '%test%'; insert into sessions (id, token_hash, user_id, expires_at) values (gen_random_uuid(), 'expired-test-day', '$UID1', now() - interval '1 day'), (gen_random_uuid(), 'expired-test-min', '$UID1', now() - inte`
- `Bash: sleep 1; ps -eo pid,args | grep -E "src/index\.ts" | grep -v grep; cat /tmp/s3.log`
- `Bash: kill -TERM 861682; sleep 1.5; cat /tmp/s3.log; ps -p 861682,861693 -o pid= || echo "both exited"`
> Graceful shutdown works. Final checks: an isolated client-only install and build (what Vercel would do), typecheck and builds for both packages, then stopping the dev stack.

- `Bash: cd /workspace/suntek/tasktrack && rm -rf /tmp/client-only && mkdir /tmp/client-only && cp -r client/index.html client/package.json client/tsconfig.json client/vite.config.ts client/src /tmp/client-only/ && cp tsconfig.base.json /tmp/ && cd /tmp/client-only && npm install --no-audit --no-fund 2>&1 | tail -1 && npm run build 2>&1 | tail -2; rm -rf /tmp/client-only /tmp/tsconfig.base.json`
- `Bash: cd /workspace/suntek/tasktrack/client && python3 - <<'EOF'
import json
p='tsconfig.json'; c=json.load(open(p)); c['include']=['src']; json.dump(c,open(p,'w'),indent=2); open(p,'a').write('\n')
n={"extends":"../tsconfig.base.json","compilerOptions":{"module":"esnext","moduleResolution":"bundler","lib":["ES2023"],"types":["node"],"noEmit":True},"include":["vite.config.ts"]}
json.dump(n,open('t`
> The client now installs and builds on its own. Running the full typecheck and builds, then stopping the dev stack:

- `Bash: npm run typecheck 2>&1 | grep -E "error TS" || echo "typecheck: clean (server + client app + client vite config)"; npm run build 2>&1 | grep -E "error|built in" ; rm -rf server/dist client/dist
curl -s -o /dev/null -w 'proxy health after hot reloads: [%{http_code}]\n' localhost:5173/api/health
grep -cE "ERR_ERL" /tmp/dev.log
kill $(ps -eo pid,args | awk '/node .*concurrently/ && !/awk/ {prin`
> All of it is done and verified with curl, and the typecheck is clean for the server and both client configs. I also found and fixed a timestamp bug you didn't ask about (point 1 below). No git commands were run.
> 
> **Is a 409 on duplicate signup acceptable?** Yes, I'd keep it. With no email verification and sign-in on success, signup can't hide whether an account exists without breaking the flow. The rate limits make bulk enumeration slow, and the duplicate path does the same bcrypt hash first, so timing doesn't give it away either. When email verification arrives, switch to a uniform "check your inbox" response. I left it unchanged.
> 
> ## Two things to look at first
> 
> 1. **Timestamps written through Prisma were stored 5 h 30 m early.** This Postgres runs in `Asia/Kolkata`, and the Prisma Postgres adapter sends and reads dates without a timezone offset. Values round-tripped correctly inside Prisma but disagreed with Postgres's own clock, so `now()`, column defaults, raw SQL and session expiry comparisons were all off. It also broke the new cleanup job: it removed a session that expired a day ago but kept one that expired a minute ago.
>    - **Fix:** the connection now pins its timezone to UTC (`server/src/db/prisma.ts`).
>    - **Verified:** Prisma's time now matches Postgres's, and new sessions are stamped at the database's current time.
>    - **Existing rows:** users and sessions created before the fix still have timestamps 5 h 30 m early. I didn't change them because your own test accounts may be among them. Recreate them or shift them if it matters; nothing breaks either way.
> 2. **The client had a second hidden hoisting dependency.** `vite.config.ts` only typechecked because the server's Node types were hoisted. I added `@types/node` to the client and gave `vite.config.ts` its own `tsconfig.node.json`, so Node globals don't leak into browser code. A copy of the client installed and built in an isolated directory now succeeds.
> 
> ## Your list
> 
> | Item | Change | How I verified it |
> |---|---|---|
> | Client deps | `react` and `react-dom` added to the client's dependencies | Isolated client-only install and build |
> | `prisma generate` without a URL | `prisma.config.ts` only sets the database URL when it's present | Generate works with no `.env`; migrate fails with Prisma's own clear error; server startup still requires the URL |
> | helmet | Default settings | Security headers present (CSP, HSTS, nosniff and others) |
> | CORS | Only the origins in `CLIENT_ORIGINS`, with credentials; required in production | Allowed origin gets the allow headers, other origins don't; preflight works |
> | Rate limits | Login: 20 per IP and 5 failed attempts per email, per 15 min. Signup: 10 per IP and 5 per email, per hour | 429 in about 3 ms versus about 215 ms for an attempt that runs bcrypt; `Retry-After` header set; differently-cased emails share one counter |
> | 72-byte cap on login | Login uses the same limit as signup | A 72-byte password plus a suffix returns 400 (it used to log in); multibyte characters counted correctly |
> | Signup transaction | User and first session created in one transaction | Made session inserts fail with a temporary database trigger: signup returned 500, no user was created, and the retry returned 201 |
> | Graceful shutdown | Waits for `server.close` to finish, then disconnects Prisma; force-closes after 10 s | An in-flight login finished during SIGTERM; a deliberately stuck request was force-closed at the timeout |
> | Session pruning | Runs at startup and then hourly, without keeping the process alive | Expired sessions removed, live session kept |
> | CSRF | Origin/Referer allowlist on every POST/PUT/PATCH/DELETE, logout included | All rejected with 403: cross-origin logout (the session stayed valid), `Origin: null`, a bad Referer, a cross-origin login, a trailing-slash lookalike and a wrong port. Allowed-origin and no-header (curl) requests pass |
> 
> ## Before deploying
> - **`TRUST_PROXY`:** set it to the number of proxies in front of the API. Behind the Vercel rewrite, every request arrives from Vercel's IPs, so without it all users share one per-IP rate-limit counter. `TRUST_PROXY=true` is rejected on purpose, because it would let clients fake their IP.
> - **`CLIENT_ORIGINS`:** must list every real client origin. Vercel preview URLs aren't covered automatically.
> - **Account lockout:** five failed logins block that email for 15 minutes, even for the real owner. That's the usual trade-off of per-account limits.
> - **Single instance only:** rate-limit counters are kept in memory, which is right for one API instance. Running several needs a shared store.
> 
> Running locally is the same as before. Add `CLIENT_ORIGINS` and `TRUST_PROXY` to your `server/.env` (see `.env.example`; I've added them to the one here), then run `npm install` and `npm run dev`.

> The background task that just got stopped was the hung shutdown test from earlier. It never finished because my `pgrep` pattern matched the test script's own command line, so its wait loop could never end. That was a bug in the test script, not in the server.
> 
> It doesn't need re-running. The part it was meant to check had already worked before the loop got stuck: the server log showed "Shutdown timeout reached, closing remaining connections" and then "Shutdown complete". I also tested normal SIGTERM draining separately, and it passed. Everything in my last summary still stands.


## My review of this step

Checked: typecheck clean. With curl: a cross-origin logout (`Origin: https://evil.example`) got 403 and the session was still valid afterwards; five wrong-password logins returned 401, and the sixth returned 429; helmet headers were present (CSP, HSTS, nosniff, X-Frame-Options). The trade-off answer on CSRF matched what I wanted (Origin allowlist, because production is same-origin through a rewrite). I agreed to keep 409 on signup for now.

Claude also found and fixed a real bug I hadn't asked about. The local Postgres runs in Asia/Kolkata, and the Prisma pg adapter was writing timestamps without an offset, so they were stored 5h30m off. Pinning the connection to UTC fixed it. This matters a lot for the timer later, so I'm keeping it.

Second-opinion review: [reviews/02-astra.md](reviews/02-astra.md)
