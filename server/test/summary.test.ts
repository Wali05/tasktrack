import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as, createTask, createUser, insertLog, resetDb, type TestUser } from "./helpers.js";

/*
 * The clock is frozen (Date only; timers and I/O run normally) so "today" is fixed:
 * NOW = 2026-12-04 07:00 UTC = 12:30 in Kolkata = 02:00 in New York.
 */
const NOW = new Date("2026-12-04T07:00:00.000Z");

let user: TestUser;
beforeEach(async () => {
  await resetDb();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  user = await createUser("Summary");
});
afterEach(() => {
  vi.useRealTimers();
});

const daily = async (tz: string, u = user) => {
  const res = await as(u).get(`/api/summary/daily?timezone=${encodeURIComponent(tz)}`);
  expect(res.status).toBe(200);
  return res.body.summary;
};
const weekly = async (tz: string, u = user) => {
  const res = await as(u).get(`/api/summary/weekly?timezone=${encodeURIComponent(tz)}`);
  expect(res.status).toBe(200);
  return res.body.weekly;
};
const byDate = (w: { days: { date: string; seconds: number }[] }) => Object.fromEntries(w.days.map((d) => [d.date, d.seconds]));

describe("a session crossing local midnight", () => {
  // 2026-12-03 23:00Z → 2026-12-04 01:30Z (2.5h)
  beforeEach(async () => {
    const task = await createTask(user, "Night shift");
    await insertLog(user, task.id, "2026-12-03T23:00:00Z", "2026-12-04T01:30:00Z");
  });

  it("is split at UTC midnight: 1h yesterday, 1.5h today", async () => {
    const d = await daily("UTC");
    expect(d).toMatchObject({ date: "2026-12-04", dayStart: "2026-12-04T00:00:00.000Z", dayEnd: "2026-12-05T00:00:00.000Z" });
    expect(d.totalSeconds).toBe(5400);
    expect(d.tasksWorkedOn).toEqual([expect.objectContaining({ title: "Night shift", seconds: 5400, isRunning: false })]);

    const w = await weekly("UTC");
    expect(w.days).toHaveLength(7);
    expect(w.days[0].date).toBe("2026-11-28");
    expect(w.days[6].date).toBe("2026-12-04");
    expect(byDate(w)).toMatchObject({ "2026-12-03": 3600, "2026-12-04": 5400, "2026-12-02": 0 });
    expect(w.totalSeconds).toBe(9000);
  });

  it("falls entirely on today in Kolkata (day starts 18:30Z) — legacy alias too", async () => {
    for (const tz of ["Asia/Kolkata", "Asia/Calcutta", "asia/kolkata"]) {
      const d = await daily(tz);
      expect(d.date).toBe("2026-12-04");
      expect(d.dayStart).toBe("2026-12-03T18:30:00.000Z");
      expect(d.totalSeconds).toBe(9000);
    }
  });

  it("falls entirely on yesterday in New York", async () => {
    const d = await daily("America/New_York");
    expect(d.dayStart).toBe("2026-12-04T05:00:00.000Z");
    expect(d.totalSeconds).toBe(0);
    expect(byDate(await weekly("America/New_York"))).toMatchObject({ "2026-12-03": 9000, "2026-12-04": 0 });
  });

  it("splits within Kolkata too when the session crosses Kolkata midnight", async () => {
    const task = await createTask(user, "Late call");
    await insertLog(user, task.id, "2026-12-03T18:00:00Z", "2026-12-03T19:00:00Z"); // 23:30 → 00:30 IST
    const d = await daily("Asia/Kolkata");
    expect(d.tasksWorkedOn.find((t: { title: string }) => t.title === "Late call").seconds).toBe(1800);
    expect(byDate(await weekly("Asia/Kolkata"))).toMatchObject({ "2026-12-03": 1800, "2026-12-04": 10_800 });
  });
});

describe("running timers", () => {
  it("count up to now", async () => {
    const task = await createTask(user, "Live");
    await insertLog(user, task.id, "2026-12-04T06:00:00Z", null);
    const d = await daily("UTC");
    expect(d.totalSeconds).toBe(3600);
    expect(d.tasksWorkedOn[0]).toMatchObject({ seconds: 3600, isRunning: true });
    expect(byDate(await weekly("UTC"))["2026-12-04"]).toBe(3600);
  });

  it("a timer started after the captured 'now' never subtracts time", async () => {
    const task = await createTask(user, "Mixed");
    await insertLog(user, task.id, "2026-12-04T05:00:00Z", "2026-12-04T06:00:00Z");
    // Simulates a start that landed after the request captured `now` (10 min later).
    await insertLog(user, task.id, "2026-12-04T07:10:00Z", null);

    const d = await daily("UTC");
    expect(d.totalSeconds).toBe(3600);
    expect(d.tasksWorkedOn).toEqual([expect.objectContaining({ title: "Mixed", seconds: 3600 })]);
    expect(byDate(await weekly("UTC"))["2026-12-04"]).toBe(3600);
    const t = (await as(user).get(`/api/tasks/${task.id}`)).body.task;
    expect(t).toMatchObject({ totalSeconds: 3600, stoppedSeconds: 3600 });
  });
});

describe("entries ending after now", () => {
  it("count only up to now (e.g. an end time recorded by a skewed clock)", async () => {
    const task = await createTask(user, "Skewed");
    await insertLog(user, task.id, "2026-12-04T06:30:00Z", "2026-12-04T07:30:00Z"); // ends 30 min after NOW
    expect((await daily("UTC")).totalSeconds).toBe(1800);
    expect(byDate(await weekly("UTC"))["2026-12-04"]).toBe(1800);
  });
});

describe("rounding", () => {
  it("daily and weekly report the same total: summed in ms, floored once", async () => {
    // Three tasks with 1.5 s each = 4.5 s → 4 s (flooring each task first would give 3).
    for (const [i, minute] of ["10", "20", "30"].entries()) {
      const task = await createTask(user, `Tiny ${i}`);
      await insertLog(user, task.id, `2026-12-04T05:${minute}:00.000Z`, `2026-12-04T05:${minute}:01.500Z`);
    }
    const d = await daily("UTC");
    expect(d.totalSeconds).toBe(4);
    expect(d.tasksWorkedOn.map((t: { seconds: number }) => t.seconds)).toEqual([1, 1, 1]);
    const w = await weekly("UTC");
    expect(byDate(w)["2026-12-04"]).toBe(4);
    expect(w.totalSeconds).toBe(4);
  });
});

describe("daylight saving", () => {
  it("a spring-forward day in Berlin is 23 hours long", async () => {
    vi.setSystemTime(new Date("2026-03-29T21:30:00Z")); // 23:30 local, after the 02:00 → 03:00 jump
    const task = await createTask(user, "DST");
    await insertLog(user, task.id, "2026-03-28T22:30:00Z", "2026-03-29T00:30:00Z"); // 23:30 → 02:30 local
    const d = await daily("Europe/Berlin");
    expect(d.dayStart).toBe("2026-03-28T23:00:00.000Z");
    expect(d.dayEnd).toBe("2026-03-29T22:00:00.000Z");
    expect(d.totalSeconds).toBe(5400);
  });
});

describe("lists", () => {
  it("reports completed today and still-open tasks for the local day", async () => {
    const done = await createTask(user, "Done today");
    await createTask(user, "Still pending");
    await as(user).patch(`/api/tasks/${done.id}`, { status: "COMPLETED" });
    const d = await daily("UTC");
    expect(d.tasksCompleted).toEqual([expect.objectContaining({ title: "Done today", completedAt: NOW.toISOString() })]);
    expect(d.openTasks).toEqual([expect.objectContaining({ title: "Still pending", status: "PENDING" })]);
    // 07:00Z is 02:00 on 4 December in New York: the same local day, so it counts there too.
    expect((await daily("America/New_York")).tasksCompleted).toHaveLength(1);
    expect((await daily("Pacific/Pago_Pago")).date).toBe("2026-12-03");
  });
});

describe("timezone validation", () => {
  it.each([
    ["%2B05:30", "Must be an IANA time zone name, e.g. Europe/Berlin"],
    ["Mars/Olympus", "Unknown time zone"],
    ["Europe/Berlin%3BDROP", "Must be an IANA time zone name, e.g. Europe/Berlin"],
  ])("rejects %s", async (tz, message) => {
    const res = await as(user).get(`/api/summary/daily?timezone=${tz}`);
    expect(res.status).toBe(400);
    expect(res.body.error.fields.timezone).toContain(message);
  });

  it("requires a timezone and rejects unknown query fields", async () => {
    expect((await as(user).get("/api/summary/weekly")).status).toBe(400);
    const res = await as(user).get("/api/summary/daily?timezone=UTC&date=2026-01-01");
    expect(res.status).toBe(400);
    expect(res.body.error.fields.date).toEqual(["Unknown field"]);
  });
});
