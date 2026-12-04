import { randomUUID } from "node:crypto";
import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../src/db/prisma.js";
import { app, as, createTask, createUser, insertLog, resetDb, type TestUser } from "./helpers.js";

/*
 * User B probes every task, timer and time-log route with user A's ids. Every probe must
 * be a 404 identical to the one for an id that doesn't exist at all, and must change nothing.
 */
let a: TestUser;
let b: TestUser;
let aTask: string; // has a stopped entry
let aRunningTask: string; // has A's running timer
let aStoppedLog: string;
let aRunningLog: string;

beforeAll(async () => {
  await resetDb();
  a = await createUser("Alice");
  b = await createUser("Bob");
  aTask = (await createTask(a, "Alice's report")).id;
  aRunningTask = (await createTask(a, "Alice's review")).id;
  aStoppedLog = (await insertLog(a, aTask, "2026-12-01T09:00:00Z", "2026-12-01T10:00:00Z")).id;
  const started = await as(a).post(`/api/tasks/${aRunningTask}/timer/start`);
  expect(started.status).toBe(201);
  aRunningLog = started.body.timeLog.id;
});

const routes = (taskId: string, logId: string) =>
  [
    ["GET", `/api/tasks/${taskId}`, undefined],
    ["PATCH", `/api/tasks/${taskId}`, { title: "pwned" }],
    ["PATCH", `/api/tasks/${taskId}`, { status: "COMPLETED" }],
    ["DELETE", `/api/tasks/${taskId}`, undefined],
    ["POST", `/api/tasks/${taskId}/timer/start`, undefined],
    ["POST", `/api/tasks/${taskId}/timer/stop`, undefined],
    ["GET", `/api/tasks/${taskId}/time-logs`, undefined],
    ["PATCH", `/api/time-logs/${logId}`, { endTime: "2026-12-01T09:30:00Z" }],
    ["DELETE", `/api/time-logs/${logId}`, undefined],
  ] as const;

function send(user: TestUser, method: string, path: string, body?: object) {
  const r = as(user);
  switch (method) {
    case "GET": return r.get(path);
    case "POST": return r.post(path, body);
    case "PATCH": return r.patch(path, body ?? {});
    case "DELETE": return r.delete(path);
    default: throw new Error(method);
  }
}

async function snapshot() {
  return {
    tasks: await prisma.task.findMany({ where: { userId: a.id }, orderBy: { id: "asc" } }),
    logs: await prisma.timeLog.findMany({ where: { userId: a.id }, orderBy: { id: "asc" } }),
  };
}

describe("cross-user access", () => {
  it.each([
    ...routes("TASK", "STOPPED").map(([m, p, body]) => [`${m} ${p}`, m, p, body, "stopped"] as const),
    ...routes("RUNNING_TASK", "RUNNING").map(([m, p, body]) => [`${m} ${p}`, m, p, body, "running"] as const),
  ])("B → A: %s is 404 like a nonexistent id", async (_label, method, template, body, which) => {
    const taskId = which === "running" ? aRunningTask : aTask;
    const logId = which === "running" ? aRunningLog : aStoppedLog;
    const path = template.replace(/RUNNING_TASK|TASK/, taskId).replace(/RUNNING|STOPPED/, logId);
    const before = await snapshot();

    const res = await send(b, method, path, body);
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");

    // Indistinguishable from an id that doesn't exist.
    const ghostPath = path.replace(taskId, randomUUID()).replace(logId, randomUUID());
    const ghost = await send(b, method, ghostPath, body);
    expect(ghost.status).toBe(404);
    expect(ghost.body).toEqual(res.body);

    expect(await snapshot()).toEqual(before);
  });

  it("B's own views never include A's data", async () => {
    expect((await as(b).get("/api/tasks")).body.tasks).toEqual([]);
    expect((await as(b).get("/api/timer/current")).body.runningTimer).toBeNull();
    const daily = (await as(b).get("/api/summary/daily?timezone=UTC")).body.summary;
    expect(daily.totalSeconds).toBe(0);
    expect(daily.tasksWorkedOn).toEqual([]);
    expect(daily.openTasks).toEqual([]);
    const weekly = (await as(b).get("/api/summary/weekly?timezone=UTC")).body.weekly;
    expect(weekly.totalSeconds).toBe(0);
  });

  it("B can't start a timer on A's task even with no timer of their own", async () => {
    expect((await as(b).post(`/api/tasks/${aTask}/timer/start`)).status).toBe(404);
    expect(await prisma.timeLog.count({ where: { userId: b.id } })).toBe(0);
  });

  it("A still sees everything intact", async () => {
    expect((await as(a).get("/api/tasks")).body.tasks).toHaveLength(2);
    expect((await as(a).get("/api/timer/current")).body.runningTimer.id).toBe(aRunningLog);
    expect((await as(a).get(`/api/tasks/${aTask}/time-logs`)).body.timeLogs.map((l: { id: string }) => l.id)).toEqual([aStoppedLog]);
  });

  it("every protected route requires authentication", async () => {
    const id = randomUUID();
    for (const [method, path] of [
      ["get", "/api/tasks"], ["post", "/api/tasks"], ["get", `/api/tasks/${id}`], ["patch", `/api/tasks/${id}`],
      ["delete", `/api/tasks/${id}`], ["post", "/api/tasks/suggest"], ["post", `/api/tasks/${id}/timer/start`],
      ["post", `/api/tasks/${id}/timer/stop`], ["get", `/api/tasks/${id}/time-logs`], ["get", "/api/timer/current"],
      ["patch", `/api/time-logs/${id}`], ["delete", `/api/time-logs/${id}`], ["get", "/api/summary/daily?timezone=UTC"],
      ["get", "/api/summary/weekly?timezone=UTC"],
    ] as const) {
      const res = await request(app)[method](path);
      expect(res.status, `${method} ${path}`).toBe(401);
    }
  });
});
