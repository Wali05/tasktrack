import { localDayRange } from "../../lib/timezone.js";
import { taskRepository } from "../../repositories/task.repository.js";
import { summaryRepository } from "../../repositories/summary.repository.js";

export const WEEK_DAYS = 7;

/** Milliseconds → whole seconds, floored once at the end of any summation. */
const toSeconds = (ms: number) => Math.floor(Math.max(0, ms) / 1000);

export const summaryService = {
  /** Summary of the user's current local day in `timezone`. */
  async daily(userId: string, timezone: string) {
    const now = new Date();
    const day = localDayRange(timezone, now);

    const [perTask, completed, open] = await Promise.all([
      summaryRepository.perTaskWithinMs(userId, day.start, day.end, now),
      taskRepository.listCompletedBetween(userId, day.start, day.end),
      taskRepository.listOpen(userId),
    ]);

    const tasks = await taskRepository.findManyOwned(userId, perTask.map((r) => r.taskId));
    const byId = new Map(tasks.map((t) => [t.id, t]));
    const tasksWorkedOn = perTask
      .flatMap((r) => {
        const task = byId.get(r.taskId);
        return task ? [{ ...task, ms: r.ms, seconds: toSeconds(r.ms), isRunning: r.isRunning }] : [];
      })
      .sort((a, b) => b.ms - a.ms);

    return {
      date: day.date,
      timezone,
      dayStart: day.start,
      dayEnd: day.end,
      generatedAt: now,
      // Floor once over the precise sum (same rule as weekly), not a sum of floored parts.
      totalSeconds: toSeconds(tasksWorkedOn.reduce((sum, t) => sum + t.ms, 0)),
      tasksWorkedOn: tasksWorkedOn.map(({ ms: _ms, ...t }) => t),
      tasksCompleted: completed,
      openTasks: open,
    };
  },

  /** Per-day totals for the last seven local days, oldest first, today last. */
  async weekly(userId: string, timezone: string) {
    const now = new Date();
    const ranges = Array.from({ length: WEEK_DAYS }, (_, i) => localDayRange(timezone, now, WEEK_DAYS - 1 - i));
    const days = await summaryRepository.totalsPerDayMs(userId, ranges, now);
    return {
      timezone,
      generatedAt: now,
      days: days.map((d) => ({ date: d.date, seconds: toSeconds(d.ms) })),
      totalSeconds: toSeconds(days.reduce((sum, d) => sum + d.ms, 0)),
    };
  },
};
