import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "../src/db/prisma.js";
import { Prisma } from "../src/generated/prisma/client.js";
import { timeLogsService } from "../src/modules/timeLogs/timeLogs.service.js";
import { timeLogRepository } from "../src/repositories/timeLog.repository.js";
import { as, createTask, createUser, insertLog, resetDb, type TestUser } from "./helpers.js";

let user: TestUser;
let taskId: string;
beforeEach(async () => {
  await resetDb();
  user = await createUser("Logs");
  taskId = (await createTask(user)).id;
});
afterEach(() => {
  vi.restoreAllMocks();
});

const patch = (id: string, body: object, u = user) => as(u).patch(`/api/time-logs/${id}`, body);
const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

describe("edit validation", () => {
  it.each([
    ["end before start", { startTime: "2026-12-01T10:00:00Z", endTime: "2026-12-01T09:00:00Z" }, "endTime", "End time must be after start time"],
    ["zero length", { startTime: "2026-12-01T09:00:00Z", endTime: "2026-12-01T09:00:00Z" }, "endTime", "End time must be after start time"],
    ["end in the future", { endTime: "2099-01-01T00:00:00Z" }, "endTime", "End time cannot be in the future"],
    ["longer than 24h", { startTime: "2026-11-29T00:00:00Z", endTime: "2026-11-30T00:00:01Z" }, "endTime", "An entry cannot be longer than 24 hours"],
    ["start moved past end", { startTime: "2026-12-01T11:00:00Z" }, "startTime", "End time must be after start time"],
    ["timestamp without zone", { endTime: "2026-12-01T09:30:00" }, "endTime", undefined],
    ["unknown field", { durationSeconds: 5 }, "durationSeconds", "Unknown field"],
    ["empty body", {}, "_root", "Provide startTime and/or endTime"],
  ])("%s → 400", async (_label, body, field, message) => {
    const log = await insertLog(user, taskId, "2026-12-01T09:00:00Z", "2026-12-01T10:00:00Z");
    const res = await patch(log.id, body);
    expect(res.status).toBe(400);
    expect(res.body.error.fields[field]).toBeDefined();
    if (message) expect(res.body.error.fields[field]).toContain(message);
    const unchanged = await prisma.timeLog.findUniqueOrThrow({ where: { id: log.id } });
    expect(unchanged.endTime!.toISOString()).toBe("2026-12-01T10:00:00.000Z");
  });

  it("accepts exactly 24 hours and returns the new duration", async () => {
    const log = await insertLog(user, taskId, "2026-12-01T09:00:00Z", "2026-12-01T10:00:00Z");
    const res = await patch(log.id, { startTime: "2026-11-30T10:00:00Z" });
    expect(res.status).toBe(200);
    expect(res.body.timeLog.durationSeconds).toBe(86_400);
  });

  it("a running entry can't be edited or deleted", async () => {
    await as(user).post(`/api/tasks/${taskId}/timer/start`);
    const running = await prisma.timeLog.findFirstOrThrow({ where: { endTime: null } });
    const edit = await patch(running.id, { startTime: hoursAgo(1) });
    expect(edit.status).toBe(409);
    expect(edit.body.error.code).toBe("TIMER_RUNNING");
    const del = await as(user).delete(`/api/time-logs/${running.id}`);
    expect(del.status).toBe(409);
    expect(del.body.error.code).toBe("TIMER_RUNNING");
  });

  it("lists, then deletes, a stopped entry", async () => {
    const log = await insertLog(user, taskId, "2026-12-01T09:00:00Z", "2026-12-01T10:00:00Z");
    const list = await as(user).get(`/api/tasks/${taskId}/time-logs`);
    expect(list.body.timeLogs).toEqual([expect.objectContaining({ id: log.id, durationSeconds: 3600, isRunning: false })]);
    expect((await as(user).delete(`/api/time-logs/${log.id}`)).status).toBe(204);
    expect((await as(user).delete(`/api/time-logs/${log.id}`)).status).toBe(404);
  });
});

describe("no overlapping entries", () => {
  it("rejects an edit that overlaps another entry with 409 naming it", async () => {
    const first = await insertLog(user, taskId, "2026-12-01T09:00:00Z", "2026-12-01T10:00:00Z");
    const second = await insertLog(user, taskId, "2026-12-01T11:00:00Z", "2026-12-01T12:00:00Z");
    const res = await patch(second.id, { startTime: "2026-12-01T09:30:00Z" });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("TIME_LOG_OVERLAP");
    expect(res.body.error.message).toMatch(/overlap/i);
    expect(res.body.error.details.conflictingEntry.id).toBe(first.id);
    const unchanged = await prisma.timeLog.findUniqueOrThrow({ where: { id: second.id } });
    expect(unchanged.startTime.toISOString()).toBe("2026-12-01T11:00:00.000Z");
  });

  it("rejects an edit that would swallow another entry entirely", async () => {
    await insertLog(user, taskId, "2026-12-01T10:00:00Z", "2026-12-01T10:30:00Z");
    const outer = await insertLog(user, taskId, "2026-12-01T12:00:00Z", "2026-12-01T13:00:00Z");
    const res = await patch(outer.id, { startTime: "2026-12-01T09:00:00Z" });
    expect(res.status).toBe(409);
  });

  it("skips empty ranges when naming the conflicting entry", async () => {
    await insertLog(user, taskId, "2026-12-01T09:45:00Z", "2026-12-01T09:45:00Z");
    const conflicting = await insertLog(user, taskId, "2026-12-01T10:00:00Z", "2026-12-01T10:30:00Z");
    const edited = await insertLog(user, taskId, "2026-12-01T11:00:00Z", "2026-12-01T12:00:00Z");
    const res = await patch(edited.id, { startTime: "2026-12-01T09:30:00Z" });
    expect(res.status).toBe(409);
    expect(res.body.error.details.conflictingEntry.id).toBe(conflicting.id);
  });

  it("maps SQLSTATE 23P01 to an overlap conflict with a localized message", async () => {
    const conflicting = await insertLog(user, taskId, "2026-12-01T09:00:00Z", "2026-12-01T10:00:00Z");
    const edited = await insertLog(user, taskId, "2026-12-01T11:00:00Z", "2026-12-01T12:00:00Z");
    const message = "Conflit avec la contrainte d’exclusion « time_logs_no_overlap »";
    vi.spyOn(timeLogRepository, "updateStopped").mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError(message, {
        code: "P2039",
        clientVersion: Prisma.prismaVersion.client,
        meta: { driverAdapterError: { cause: { originalCode: "23P01", originalMessage: message } } },
      }),
    );

    const res = await patch(edited.id, { startTime: "2026-12-01T09:30:00Z" });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("TIME_LOG_OVERLAP");
    expect(res.body.error.details.conflictingEntry.id).toBe(conflicting.id);
  });

  it("treats the running entry as open-ended", async () => {
    const other = await createTask(user, "Other");
    const stopped = await insertLog(user, taskId, hoursAgo(5), hoursAgo(4));
    await insertLog(user, other.id, hoursAgo(2), null); // running since 2h ago
    const res = await patch(stopped.id, { endTime: hoursAgo(1) }); // would run into the timer
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("TIME_LOG_OVERLAP");
    expect(res.body.error.message).toMatch(/running timer/);
    expect(res.body.error.details.conflictingEntry.isRunning).toBe(true);
  });

  it("allows back-to-back entries (end == next start)", async () => {
    await insertLog(user, taskId, "2026-12-01T09:00:00Z", "2026-12-01T10:00:00Z");
    const second = await insertLog(user, taskId, "2026-12-01T11:00:00Z", "2026-12-01T12:00:00Z");
    expect((await patch(second.id, { startTime: "2026-12-01T10:00:00Z" })).status).toBe(200);
  });

  it("only applies per user", async () => {
    const other = await createUser("Other");
    const otherTask = await createTask(other);
    await insertLog(user, taskId, "2026-12-01T09:00:00Z", "2026-12-01T10:00:00Z");
    const theirs = await insertLog(other, otherTask.id, "2026-12-01T11:00:00Z", "2026-12-01T12:00:00Z");
    expect((await patch(theirs.id, { startTime: "2026-12-01T09:00:00Z" }, other)).status).toBe(200);
  });

  it("is enforced by the database itself", async () => {
    await insertLog(user, taskId, "2026-12-01T09:00:00Z", "2026-12-01T10:00:00Z");
    await expect(insertLog(user, taskId, "2026-12-01T09:59:59Z", "2026-12-01T11:00:00Z")).rejects.toThrow(/time_logs_no_overlap/);
    await expect(insertLog(user, taskId, "2026-12-01T08:00:00Z", null)).rejects.toThrow(/time_logs_no_overlap/);
  });
});

describe("concurrent edits", () => {
  it("two PATCHes changing opposite bounds both apply (row lock, no lost update)", async () => {
    for (let i = 0; i < 5; i++) {
      const day = `2026-11-${String(20 + i).padStart(2, "0")}`;
      const log = await insertLog(user, taskId, `${day}T09:00:00Z`, `${day}T10:00:00Z`);
      const [a, b] = await Promise.all([
        patch(log.id, { startTime: `${day}T08:00:00Z` }),
        patch(log.id, { endTime: `${day}T10:30:00Z` }),
      ]);
      expect([a.status, b.status]).toEqual([200, 200]);
      const final = await prisma.timeLog.findUniqueOrThrow({ where: { id: log.id } });
      expect([final.startTime.toISOString(), final.endTime!.toISOString()]).toEqual([
        `${day}T08:00:00.000Z`,
        `${day}T10:30:00.000Z`,
      ]);
    }
  });

  it("retries a deadlocked edit and reports the entry that won the gap", async () => {
    const winner = await insertLog(user, taskId, "2026-12-01T09:00:00Z", "2026-12-01T10:00:00Z");
    const loser = await insertLog(user, taskId, "2026-12-01T13:00:00Z", "2026-12-01T14:00:00Z");
    const gap = { startTime: "2026-12-01T11:00:00Z", endTime: "2026-12-01T12:00:00Z" };
    const lock = vi.spyOn(timeLogRepository, "lockOwned");
    vi.spyOn(timeLogRepository, "updateStopped").mockImplementationOnce(async () => {
      // Commit the competing edit before surfacing the adapter's deadlock error.
      expect((await patch(winner.id, gap)).status).toBe(200);
      throw new Prisma.PrismaClientKnownRequestError("Transaction deadlock", {
        code: "P2034",
        clientVersion: Prisma.prismaVersion.client,
      });
    });

    const res = await patch(loser.id, gap);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("TIME_LOG_OVERLAP");
    expect(res.body.error.details.conflictingEntry.id).toBe(winner.id);
    expect(lock.mock.calls.map(([, , id]) => id)).toEqual([loser.id, winner.id, loser.id]);
    expect(lock.mock.calls[2]![0]).not.toBe(lock.mock.calls[0]![0]);
  });

  it("stops retrying after three transaction write conflicts", async () => {
    const log = await insertLog(user, taskId, "2026-12-01T09:00:00Z", "2026-12-01T10:00:00Z");
    const deadlock = new Prisma.PrismaClientKnownRequestError("Transaction deadlock", {
      code: "P2034",
      clientVersion: Prisma.prismaVersion.client,
    });
    const update = vi.spyOn(timeLogRepository, "updateStopped").mockRejectedValue(deadlock);

    await expect(timeLogsService.update(user.id, log.id, { endTime: new Date("2026-12-01T10:30:00Z") })).rejects.toBe(deadlock);
    expect(update).toHaveBeenCalledTimes(3);
  });
});
