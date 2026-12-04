# 01 — Monorepo foundation, schema and cookie-session auth

Model: claude-opus-5-5 (effort: medium) · Claude Code session `34fdfa84-ee39-4504-b0a8-1b8f09215d84`

## Prompt (verbatim)

```text
I'm building a take-home assignment: a task and time tracking web app where users sign up, manage their own tasks, track time on them with a start/stop timer, and see a daily productivity summary. The company works mainly in TypeScript and React, so the entire codebase is TypeScript with strict mode on both sides.

Set this up as a monorepo with a client and a server package. The client is React with Vite and Tailwind. The server is Express with Prisma on PostgreSQL, using Zod for request validation. A local Postgres is already running and reachable at postgresql://tasktrack:tasktrack@127.0.0.1:5432/tasktrack. The client should reach the API through the Vite dev proxy under /api so there is no CORS setup in development, and a single root command should start both.

In this first step, build the foundation and authentication only, no task features yet. Design the Prisma schema for users, sessions, tasks and time logs now so the data model is settled: tasks have a title, an optional description, the original natural-language input, and a status of Pending, In Progress or Completed; a time log belongs to a task and a user and has a start time and a nullable end time, where a null end time means the timer is running. Enforce at the database level that a user can have at most one running timer at a time.

For auth, use server-side sessions stored in Postgres and delivered as an httpOnly, SameSite=Lax cookie (Secure in production), not JWTs in localStorage. Hash passwords with bcrypt. Expose signup, login, logout and a current-user endpoint, plus a requireAuth middleware that every future protected route will use. Login failures must not reveal whether the email exists. Validation errors return 400 with field-level details, unauthenticated requests return 401, duplicate signup returns 409, and all errors go through one central error handler with a consistent JSON shape. Keep routes, controllers and data access cleanly separated.

On the client, set up only the API helper and a minimal page that shows whether the API health check responds; the real UI comes later. Don't add dependencies beyond what this needs, and don't run any git commands, I handle commits myself. When you're done, run the migration, verify signup, login, me and logout work end to end with curl including the cookie, and give me the commands to run everything locally.
```

## Claude's final reply (verbatim)

The foundation and auth are built. The migration is applied, and signup, login, me and logout all work end to end with curl, cookie included, through the Vite proxy. Both packages typecheck under strict mode and build. I didn't run any git commands.

## Run it locally

```bash
cd /workspace/suntek/tasktrack
cp server/.env.example server/.env   # already done here; .env is gitignored
npm install                          # also runs `prisma generate`
npm run db:migrate                   # applies the init migration
npm run dev                          # API on :4000 and Vite on :5173, together
```

Open http://localhost:5173. The page shows whether the API health check responds; it also reports whether the database is reachable. `npm run typecheck` and `npm run build` work from the root too.

## Curl check (what I ran)

```bash
B=localhost:5173/api/auth
curl -i -c jar.txt -H 'Content-Type: application/json' \
  -d '{"email":"alice@example.com","name":"Alice","password":"correct horse"}' $B/signup   # 201 + Set-Cookie
curl -b jar.txt $B/me                                                                     # 200
curl -i -b jar.txt -c jar.txt -X POST $B/logout                                           # 204, cookie cleared
curl -b jar.txt $B/me                                                                     # 401
curl -i -c jar.txt -H 'Content-Type: application/json' \
  -d '{"email":"alice@example.com","password":"correct horse"}' $B/login                  # 200 + new cookie
curl -b jar.txt $B/me                                                                     # 200
```

Results:
- **Cookie:** `HttpOnly; SameSite=Lax`, with `Secure` added when `NODE_ENV=production`.
- **Errors:** duplicate signup gave 409, bad input gave 400 with per-field messages, broken JSON gave 400, unknown routes gave 404, and a missing or fake cookie gave 401.
- **Login failures:** a wrong password and an unknown email return exactly the same 401 response. For an unknown email the server still runs a bcrypt check, so response timing doesn't reveal it either.
- **Error shape:** every error looks like `{ "error": { "code", "message", "fields"? } }`.

## Data model
- **One running timer per user:** enforced by a unique index on `time_logs(user_id)` that only covers rows where `end_time` is null. Prisma's schema can't express this, so it's added by hand in the migration SQL. I checked that Prisma won't try to drop it in later migrations.
- **Two extra database rules:**
  - A time log can only point at a task owned by the same user.
  - A timer can't end before it started.
- **Verified directly in Postgres:** a second running timer, logging time on another user's task, an end before the start, and an invalid status were all rejected. The test ran inside a transaction that was rolled back.
- **Status values:** stored as `PENDING`, `IN_PROGRESS` and `COMPLETED`.

## Auth design
- **Session tokens:** random tokens, with only a SHA-256 hash stored in the `sessions` table, so a database leak exposes no usable sessions. Sessions expire after a fixed 7 days (`SESSION_TTL_DAYS`).
- **Login** deletes any session the browser already held before issuing a new one.
- **Logout** always returns 204, even with no session.
- **Code layout:** routes → controller → service → repository.
- **Protecting future routes:** mount them as `api.use("/tasks", requireAuth, tasksRouter)` (marked in `server/src/app.ts`) and read the user with `getAuth(req)`.

## Things to know
- **The natural-language input field is required.** Only the description is optional, as your spec reads. If tasks will ever be created without natural-language input, it needs to become nullable.
- **Versions:** TypeScript 7, Express 5, Zod 4, Prisma 7.10.1 (pinned, since npm's `latest` tag for Prisma is currently an 8.0 release candidate), Vite 8, Tailwind 4.
  - Prisma 7 needs the `@prisma/adapter-pg` package and a `prisma.config.ts` file.
  - `.env` is loaded with Node's built-in loader instead of the dotenv package.
- **Root `package.json` has an `allowScripts` block.** npm 11 asked me to approve the install scripts for prisma, @prisma/engines, esbuild and bcrypt; without that approval, installs on npm 11 skip them.
- **Not included yet:** rate limiting on login and sliding session renewal. Both are worth adding before production.


## Working trace

Intermediate messages and the commands/edits Claude ran while working, in order. Long commands are cut to their first lines; the full stream is in `raw/`.

- `Bash: ls -la && node -v && npm -v && (pnpm -v 2>/dev/null || echo nopnpm) && psql --version 2>/dev/null; ls ~/.claude/projects/-workspace-suntek-tasktrack/memory/ 2>/dev/null`
- `Bash: psql postgresql://tasktrack:tasktrack@127.0.0.1:5432/tasktrack -c "select version(); select current_user; \dt" 2>&1 | head; psql postgresql://tasktrack:tasktrack@127.0.0.1:5432/tasktrack -tc "select rolcreatedb from pg_roles where rolname=current_user"`
- `Bash: for p in prisma @prisma/client express zod bcrypt bcryptjs vite react @vitejs/plugin-react tailwindcss @tailwindcss/vite typescript tsx concurrently cookie-parser @types/express @types/node; do echo "$p $(npm view $p version 2>&1 | tail -1)"; done`
- `Bash: npm view typescript dist-tags; npm view prisma dist-tags; npm view @prisma/adapter-pg version; npm view pg version; npm view @types/bcrypt version; npm view @types/cookie-parser version; npm view @types/react version; npm view @types/react-dom version; npm view react-dom version`
- `Bash: mkdir -p server/src/{config,db,lib,middleware,modules/auth,modules/health,repositories,types} server/prisma client/src/lib
cat > package.json <<'EOF'
{
  "name": "tasktrack",
  "private": true,
  "workspaces": [`
> I'm scaffolding the monorepo now (root workspace done; server package next, then the Prisma schema, auth, and client).

- `Bash: cd /workspace/suntek/tasktrack/server && cat > package.json <<'EOF'
{
  "name": "@tasktrack/server",
  "private": true,
  "type": "module",
  "scripts": {`
- `Bash: cat server/package.json | sed -n '/depend/,$p'; ls node_modules/.bin | grep -E "prisma|tsc|tsx"`
> Nothing got installed because the postinstall hook ran before Prisma and the schema were in place. I'll write the schema first, then install.

- `Bash: cd /workspace/suntek/tasktrack/server && cat > prisma.config.ts <<'EOF'
import { existsSync } from "node:fs";
import { defineConfig, env } from "prisma/config";

// Prisma 7 no longer auto-loads .env; use Node's built-in loader (no dotenv dependency).
if (existsSync(".env")) process.loadEnvFile(".env");`
- `Bash: npm install-scripts ls 2>&1 | head -30; sed -n '/depend/,$p' server/package.json`
- `Bash: npm install-scripts approve @prisma/engines esbuild prisma 2>&1 | tail -3; npm i -w server express@^5.3.0 zod@^4.6.7 bcrypt@^6.0.0 cookie-parser@^1.4.7 @prisma/client@7.10.1 @prisma/adapter-pg@7.10.1 2>&1 | tail -3; sed -n '/depend/,$p' server/package.json; cat package.json | grep -A5 allow`
- `Bash: npm install-scripts approve bcrypt 2>&1 | tail -1; cat server/package.json; ls node_modules/.bin | grep -E "^(prisma|tsc|tsx)$"`
- `Bash: cd /workspace/suntek/tasktrack/server && npx prisma migrate dev --create-only --name init 2>&1 | tail -8; ls prisma/migrations/*/`
- `Bash: cat prisma/migrations/*/migration.sql | tail -30`
- `Bash: cat >> prisma/migrations/*_init/migration.sql <<'EOF'

-- ---------------------------------------------------------------------------
-- Hand-written constraints (not expressible in schema.prisma)
-- ---------------------------------------------------------------------------
`
> Migration applied, and a diff confirms future migrations won't drop the partial index. Writing the server source now.

- `Bash: cd /workspace/suntek/tasktrack/server/src && ls generated/prisma && cat > config/env.ts <<'EOF'
import { existsSync } from "node:fs";
import { z } from "zod";

// Load server/.env if present (Node's built-in loader; real env vars take precedence).
if (existsSync(".env")) process.loadEnvFile(".env");`
- `Bash: cat > repositories/user.repository.ts <<'EOF'
import { prisma } from "../db/prisma.js";
import type { PublicUser } from "../types/auth.js";

/** Columns safe to return to clients — never includes passwordHash. */
export const publicUserSelect = {`
> Server typechecks cleanly under strict mode. Checking that the compiled build also runs (ESM import resolution for the generated Prisma client):

- `Bash: npm run build 2>&1 | tail -2 && (PORT=4100 timeout 4 node dist/index.js & sleep 2.5; curl -s localhost:4100/api/health; echo) ; sleep 2; rm -rf dist`
> Server works from the compiled build too. Now the client package.

- `Bash: cd /workspace/suntek/tasktrack/client && cat > package.json <<'EOF'
{
  "name": "@tasktrack/client",
  "private": true,
  "type": "module",
  "scripts": {`
- `Bash: npm run typecheck 2>&1 | tail -5 && npm run build -w client 2>&1 | tail -5; rm -rf client/dist`
> Both packages typecheck and build. Starting both with the root `npm run dev` and testing through the Vite proxy:

- `Bash: (npm run dev > /tmp/dev.log 2>&1 &) ; for i in $(seq 1 30); do curl -sf localhost:5173/api/health >/dev/null && break; sleep 0.5; done; cat /tmp/dev.log | tail -8; echo; curl -s localhost:5173/api/health; echo; curl -s localhost:5173/ | head -5`
- `Bash: cd /tmp && rm -f jar.txt && B=localhost:5173/api/auth; E="alice$RANDOM@example.com"
s(){ echo; echo "### $1"; }
s "signup (201, Set-Cookie)"; curl -s -i -c jar.txt -H 'Content-Type: application/json' -d "{\"email\":\"  ${E^^} \",\"name\":\"Alice\",\"password\":\"correct horse\"}" $B/signup | grep -iE "^HTTP|^set-cookie|^\{"
s "me with signup cookie (200)"; curl -s -w ' [%{http_code}]' -b jar`
> The whole auth flow passes. Two things left: make the "missing field" messages friendlier than Zod's defaults, and test the database constraints directly.

- `Bash: cd /workspace/suntek/tasktrack/server && python3 - <<'EOF'
p='src/modules/auth/auth.schemas.ts'
s=open(p).read()
s=s.replace('const email = z\n  .string()','const email = z\n  .string({ error: "Email is required" })')
s=s.replace('name: z.string().trim()','name: z.string({ error: "Name is required" }).trim()')
s=s.replace('password: z\n    .string()\n','password: z\n    .string({ error: "Pas`
- `Bash: cd /workspace/suntek/tasktrack && sleep 1; curl -s -w ' [%{http_code}]\n' -X POST localhost:5173/api/auth/signup; pkill -f concurrently; pkill -f "tsx watch"; pkill -f vite; sleep 1; npm run typecheck 2>&1 | grep -iE "error" || echo "typecheck clean"; find . -path ./node_modules -prune -o -path ./server/src/generated -prune -o -type f -not -path './.git/*' -print | sort`
- `Bash: cd /workspace/suntek/tasktrack && pgrep -af "vite|tsx|concurrently" | grep -v pgrep; npm run typecheck 2>&1 | grep -iE "error" || echo "typecheck clean"; find . -path ./node_modules -prune -o -path ./server/src/generated -prune -o -type f -not -path './.git/*' -print | sort`
> The foundation and auth are built. The migration is applied, and signup, login, me and logout all work end to end with curl, cookie included, through the Vite proxy. Both packages typecheck under strict mode and build. I didn't run any git commands.
> 
> ## Run it locally
> 
> ```bash
> cd /workspace/suntek/tasktrack
> cp server/.env.example server/.env   # already done here; .env is gitignored
> npm install                          # also runs `prisma generate`
> npm run db:migrate                   # applies the init migration
> npm run dev                          # API on :4000 and Vite on :5173, together
> ```
> 
> Open http://localhost:5173. The page shows whether the API health check responds; it also reports whether the database is reachable. `npm run typecheck` and `npm run build` work from the root too.
> 
> ## Curl check (what I ran)
> 
> ```bash
> B=localhost:5173/api/auth
> curl -i -c jar.txt -H 'Content-Type: application/json' \
>   -d '{"email":"alice@example.com","name":"Alice","password":"correct horse"}' $B/signup   # 201 + Set-Cookie
> curl -b jar.txt $B/me                                                                     # 200
> curl -i -b jar.txt -c jar.txt -X POST $B/logout                                           # 204, cookie cleared
> curl -b jar.txt $B/me                                                                     # 401
> curl -i -c jar.txt -H 'Content-Type: application/json' \
>   -d '{"email":"alice@example.com","password":"correct horse"}' $B/login                  # 200 + new cookie
> curl -b jar.txt $B/me                                                                     # 200
> ```
> 
> Results:
> - **Cookie:** `HttpOnly; SameSite=Lax`, with `Secure` added when `NODE_ENV=production`.
> - **Errors:** duplicate signup gave 409, bad input gave 400 with per-field messages, broken JSON gave 400, unknown routes gave 404, and a missing or fake cookie gave 401.
> - **Login failures:** a wrong password and an unknown email return exactly the same 401 response. For an unknown email the server still runs a bcrypt check, so response timing doesn't reveal it either.
> - **Error shape:** every error looks like `{ "error": { "code", "message", "fields"? } }`.
> 
> ## Data model
> - **One running timer per user:** enforced by a unique index on `time_logs(user_id)` that only covers rows where `end_time` is null. Prisma's schema can't express this, so it's added by hand in the migration SQL. I checked that Prisma won't try to drop it in later migrations.
> - **Two extra database rules:**
>   - A time log can only point at a task owned by the same user.
>   - A timer can't end before it started.
> - **Verified directly in Postgres:** a second running timer, logging time on another user's task, an end before the start, and an invalid status were all rejected. The test ran inside a transaction that was rolled back.
> - **Status values:** stored as `PENDING`, `IN_PROGRESS` and `COMPLETED`.
> 
> ## Auth design
> - **Session tokens:** random tokens, with only a SHA-256 hash stored in the `sessions` table, so a database leak exposes no usable sessions. Sessions expire after a fixed 7 days (`SESSION_TTL_DAYS`).
> - **Login** deletes any session the browser already held before issuing a new one.
> - **Logout** always returns 204, even with no session.
> - **Code layout:** routes → controller → service → repository.
> - **Protecting future routes:** mount them as `api.use("/tasks", requireAuth, tasksRouter)` (marked in `server/src/app.ts`) and read the user with `getAuth(req)`.
> 
> ## Things to know
> - **The natural-language input field is required.** Only the description is optional, as your spec reads. If tasks will ever be created without natural-language input, it needs to become nullable.
> - **Versions:** TypeScript 7, Express 5, Zod 4, Prisma 7.10.1 (pinned, since npm's `latest` tag for Prisma is currently an 8.0 release candidate), Vite 8, Tailwind 4.
>   - Prisma 7 needs the `@prisma/adapter-pg` package and a `prisma.config.ts` file.
>   - `.env` is loaded with Node's built-in loader instead of the dotenv package.
> - **Root `package.json` has an `allowScripts` block.** npm 11 asked me to approve the install scripts for prisma, @prisma/engines, esbuild and bcrypt; without that approval, installs on npm 11 skip them.
> - **Not included yet:** rate limiting on login and sliding session renewal. Both are worth adding before production.


## My review of this step

Checked: read the schema, the hand-written migration SQL and the auth module. `npm run typecheck` passed. Started both apps with `npm run dev`, then used curl through the Vite proxy: signup 201 with an HttpOnly, SameSite=Lax cookie; duplicate signup 409; `/me` 200; logout 204; the old cookie returned 401 on `/me` after logout (session row deleted, not just the cookie cleared); wrong password and unknown email gave the same 401 body; a bad body gave 400 with field errors.

Accepted and committed as the base. A second review (Astra, linked below) raised several real issues, which I verified myself before putting them in the next prompt: the client didn't declare react/react-dom; `prisma generate` failed with no DATABASE_URL (reproduced); login allowed longer passwords than signup's 72-byte bcrypt cap; no rate limiting; signup wasn't transactional; shutdown didn't drain. I didn't act on the deploy-routing finding yet; it belongs to the deploy step.

Second-opinion review: [reviews/01-astra.md](reviews/01-astra.md)
