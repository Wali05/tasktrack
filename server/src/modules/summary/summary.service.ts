import { localDayRange } from "../../lib/timezone.js";
import { taskRepository } from "../../repositories/task.repository.js";
import { summaryRepository } from "../../repositories/summary.repository.js";

export const WEEK_DAYS = 7;

export const summaryService = {
  /** Summary of the user's current local day in `timezone`. */
  async daily(userId: string, timezone: string) {
    const now = new Date();
    const day = localDayRange(timezone, now);

    const [perTask, completed, open] = await Promise.all([
      summaryRepository.perTaskWithin(userId, day.start, day.end, now),
      taskRepository.listCompletedBetween(userId, day.start, day.end),
      taskRepository.listOpen(userId),
    ]);

    const tasks = await taskRepository.findManyOwned(userId, perTask.map((r) => r.taskId));
    const byId = new Map(tasks.map((t) => [t.id, t]));
    const tasksWorkedOn = perTask
      .flatMap((r) => {
        const task = byId.get(r.taskId);
        return task ? [{ ...task, seconds: Math.max(0, r.seconds), isRunning: r.isRunning }] : [];
      })
      .sort((a, b) => b.seconds - a.seconds);

    return {
      date: day.date,
      timezone,
      dayStart: day.start,
      dayEnd: day.end,
      generatedAt: now,
      totalSeconds: tasksWorkedOn.reduce((sum, t) => sum + t.seconds, 0),
      tasksWorkedOn,
      tasksCompleted: completed,
      openTasks: open,
    };
  },

  /** Per-day totals for the last seven local days, oldest first, today last. */
  async weekly(userId: string, timezone: string) {
    const now = new Date();
    const ranges = Array.from({ length: WEEK_DAYS }, (_, i) => localDayRange(timezone, now, WEEK_DAYS - 1 - i));
    const days = await summaryRepository.totalsPerDay(userId, ranges, now);
    return {
      timezone,
      generatedAt: now,
      days,
      totalSeconds: days.reduce((sum, d) => sum + d.seconds, 0),
    };
  },
};
