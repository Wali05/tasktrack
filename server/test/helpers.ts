import { randomUUID } from "node:crypto";
import request from "supertest";
import { createApp } from "../src/app.js";
import { prisma, withTransaction } from "../src/db/prisma.js";
import { authService } from "../src/modules/auth/auth.service.js";
import { SESSION_COOKIE } from "../src/modules/auth/session.cookie.js";
import { assertTestDatabaseName } from "./testEnv.js";

export const app = createApp();
export const ORIGIN = "http://localhost:5173";
export const PASSWORD = "correct horse battery";

/** Empties every table. Test files run sequentially, so this never races another file. */
export async function resetDb(): Promise<void> {
  await withTransaction(async (tx) => {
    // Check the server's database name on the same connection that would truncate it.
    const [database] = await tx.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`;
    assertTestDatabaseName(database?.name ?? "");
    await tx.$executeRaw`TRUNCATE TABLE time_logs, tasks, sessions, users CASCADE`;
  });
}

export interface TestUser {
  id: string;
  email: string;
  cookie: string;
}

/** Creates a user and session through the service layer (bypasses the HTTP signup rate limit). */
export async function createUser(name = "Test User"): Promise<TestUser> {
  const email = `${name.toLowerCase().replace(/\W+/g, "-")}-${randomUUID().slice(0, 8)}@example.test`;
  const { user, session } = await authService.signup({ email, name, password: PASSWORD });
  return { id: user.id, email, cookie: `${SESSION_COOKIE}=${session.token}` };
}

/** Supertest requests carrying a user's session cookie (no Origin: a non-browser client). */
export function as(user: { cookie: string }) {
  return {
    get: (path: string) => request(app).get(path).set("Cookie", user.cookie),
    post: (path: string, body?: object) => {
      const req = request(app).post(path).set("Cookie", user.cookie);
      return body === undefined ? req : req.send(body);
    },
    patch: (path: string, body: object) => request(app).patch(path).set("Cookie", user.cookie).send(body),
    delete: (path: string) => request(app).delete(path).set("Cookie", user.cookie),
  };
}

export async function createTask(user: TestUser, naturalLanguageInput = "Write the report"): Promise<{ id: string; title: string; status: string }> {
  const res = await as(user).post("/api/tasks", { naturalLanguageInput });
  if (res.status !== 201) throw new Error(`createTask failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.task;
}

/** Inserts a time entry directly (for fixtures with exact past times). */
export function insertLog(user: TestUser, taskId: string, start: string, end: string | null) {
  return prisma.timeLog.create({
    data: { userId: user.id, taskId, startTime: new Date(start), endTime: end ? new Date(end) : null },
  });
}

/** Parses a Set-Cookie header into its attributes (lower-cased names). */
export function parseSetCookie(header: string | string[] | undefined) {
  const raw = (Array.isArray(header) ? header : header ? [header] : []).find((c) => c.startsWith(`${SESSION_COOKIE}=`));
  if (!raw) return null;
  const [pair, ...attrs] = raw.split(";").map((s) => s.trim());
  const attributes = new Map(attrs.map((a) => {
    const [k, ...v] = a.split("=");
    return [k!.toLowerCase(), v.join("=") || true] as const;
  }));
  return { value: pair!.slice(SESSION_COOKIE.length + 1), attributes };
}
