import pg from "pg";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "../src/db/prisma.js";
import { as, createTask, createUser, insertLog, resetDb, type TestUser } from "./helpers.js";

let user: TestUser;
beforeEach(async () => {
  await resetDb();
  user = await createUser("Timer");
});
afterEach(() => {
  vi.useRealTimers();
});

const start = (taskId: string, u = user) => as(u).post(`/api/tasks/${taskId}/timer/start`);
const stop = (taskId: string, u = user) => as(u).post(`/api/tasks/${taskId}/timer/stop`);

describe("start and stop", () => {
  it("stamps both times on the server and records the exact duration", async () => {
    const task = await createTask(user);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-04T09:00:00.000Z"));
    const started = await start(task.id);
    expect(started.status).toBe(201);
    expect(started.body.timeLog).toMatchObject({ startTime: "2026-12-04T09:00:00.000Z", endTime: null, isRunning: true });
    expect(started.body.serverTime).toBe("2026-12-04T09:00:00.000Z");
    const current = await as(user).get("/api/timer/current");
    expect(current.body.serverTime).toBe("2026-12-04T09:00:00.000Z");

    vi.setSystemTime(new Date("2026-12-04T09:01:30.400Z"));
    const stopped = await stop(task.id);
    expect(stopped.status).toBe(200);
    expect(stopped.body.serverTime).toBe("2026-12-04T09:01:30.400Z");
    expect(stopped.body.timeLog).toMatchObject({
      startTime: "2026-12-04T09:00:00.000Z",
      endTime: "2026-12-04T09:01:30.400Z",
      isRunning: false,
      durationSeconds: 90,
    });
    const t = (await as(user).get(`/api/tasks/${task.id}`)).body.task;
    expect(t).toMatchObject({ totalSeconds: 90, stoppedSeconds: 90, isRunning: false });
  });

  it("refuses client-supplied timestamps", async () => {
    const task = await createTask(user);
    const res = await as(user).post(`/api/tasks/${task.id}/timer/start`, { startTime: "2020-01-01T00:00:00Z" });
    expect(res.status).toBe(400);
    expect(res.body.error.fields.startTime).toEqual(["Unknown field"]);
  });

  it("moves a Pending task to In Progress on start", async () => {
    const task = await createTask(user);
    expect(task.status).toBe("PENDING");
    expect((await start(task.id)).body.taskStatus).toBe("IN_PROGRESS");
    expect((await as(user).get(`/api/tasks/${task.id}`)).body.task.status).toBe("IN_PROGRESS");
  });

  it("returns 409 with the running entry when a timer is already running", async () => {
    const first = await createTask(user, "First");
    const second = await createTask(user, "Second");
    const running = (await start(first.id)).body.timeLog;

    const same = await start(first.id);
    expect(same.status).toBe(409);
    expect(same.body.error.code).toBe("TIMER_ALREADY_RUNNING");

    const other = await start(second.id);
    expect(other.status).toBe(409);
    expect(other.body.error.code).toBe("TIMER_ALREADY_RUNNING");
    expect(other.body.error.details.runningTimer).toMatchObject({ id: running.id, taskId: first.id, task: { title: "First" } });
  });

  it("returns 409 when stopping a task with nothing running", async () => {
    const first = await createTask(user, "First");
    const second = await createTask(user, "Second");
    expect((await stop(first.id)).body.error.code).toBe("NO_RUNNING_TIMER");
    await start(first.id);
    const res = await stop(second.id);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("NO_RUNNING_TIMER");
    await stop(first.id);
    expect((await stop(first.id)).status).toBe(409);
  });

  it("exposes the running timer for restoring after a refresh", async () => {
    const task = await createTask(user, "Restore me");
    expect((await as(user).get("/api/timer/current")).body.runningTimer).toBeNull();
    const started = (await start(task.id)).body.timeLog;
    const current = (await as(user).get("/api/timer/current")).body.runningTimer;
    expect(current).toMatchObject({ id: started.id, startTime: started.startTime, task: { id: task.id, title: "Restore me" } });
  });

  it("completing a task stops its timer; a completed task can't be started until reopened", async () => {
    const task = await createTask(user);
    await start(task.id);
    const completed = await as(user).patch(`/api/tasks/${task.id}`, { status: "COMPLETED" });
    expect(completed.status).toBe(200);
    expect(completed.body.task.completedAt).not.toBeNull();
    expect((await as(user).get("/api/timer/current")).body.runningTimer).toBeNull();
    expect(await prisma.timeLog.count({ where: { userId: user.id, endTime: null } })).toBe(0);

    const blocked = await start(task.id);
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe("TASK_COMPLETED");

    const reopened = await as(user).patch(`/api/tasks/${task.id}`, { status: "IN_PROGRESS" });
    expect(reopened.body.task.completedAt).toBeNull();
    expect((await start(task.id)).status).toBe(201);
  });

  it("refuses to start a timer that would overlap an existing entry", async () => {
    const task = await createTask(user);
    // An entry ending in the future can only come from outside the API (e.g. clock skew).
    await insertLog(user, task.id, new Date(Date.now() - 60_000).toISOString(), new Date(Date.now() + 3_600_000).toISOString());
    const res = await start(task.id);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("TIME_LOG_OVERLAP");
  });
});

describe("concurrent starts", () => {
  it("parallel starts on different tasks: exactly one wins, the rest get a clean 409", async () => {
    const tasks = await Promise.all(Array.from({ length: 8 }, (_, i) => createTask(user, `Race ${i}`)));
    for (let round = 0; round < 3; round++) {
      const results = await Promise.all(tasks.map((t) => start(t.id)));
      const statuses = results.map((r) => r.status).sort();
      expect(statuses).toEqual([201, 409, 409, 409, 409, 409, 409, 409]);
      for (const r of results.filter((x) => x.status === 409)) {
        expect(r.body.error.code).toBe("TIMER_ALREADY_RUNNING");
      }
      expect(await prisma.timeLog.count({ where: { userId: user.id, endTime: null } })).toBe(1);
      const winner = results.find((r) => r.status === 201)!.body.timeLog.taskId;
      expect((await stop(winner)).status).toBe(200);
    }
  });

  it("parallel starts on the same task: exactly one wins", async () => {
    const task = await createTask(user);
    const results = await Promise.all(Array.from({ length: 6 }, () => start(task.id)));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409, 409, 409, 409]);
  });

  it("losing the race at the database (not the pre-check) still yields 409 with the winner", async () => {
    const mine = await createTask(user, "Mine");
    const theirs = await createTask(user, "Concurrent");
    // Hold an uncommitted running entry in another transaction: the API's pre-check can't
    // see it, so its insert blocks on the constraints and fails once this one commits.
    const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    try {
      await client.query("BEGIN");
      const { rows } = await client.query<{ id: string }>(
        "INSERT INTO time_logs (id, task_id, user_id, start_time) VALUES (gen_random_uuid(), $1, $2, now()) RETURNING id",
        [theirs.id, user.id],
      );
      const pending = start(mine.id).then((r) => r); // in flight, blocked in Postgres
      await new Promise((resolve) => setTimeout(resolve, 400));
      await client.query("COMMIT");
      const res = await pending;
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe("TIMER_ALREADY_RUNNING");
      expect(res.body.error.details.runningTimer.id).toBe(rows[0]!.id);
    } finally {
      await client.end();
    }
  });
});
