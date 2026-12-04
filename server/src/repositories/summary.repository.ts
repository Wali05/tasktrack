import { prisma, type DbClient } from "../db/prisma.js";
import type { LocalDayRange } from "../lib/timezone.js";

/*
 * Day boundaries arrive as UTC instants (see lib/timezone.ts). Only the part of each
 * entry that overlaps a day is counted:
 *
 *   overlap = LEAST(COALESCE(end_time, now), day_end) - GREATEST(start_time, day_start)
 *
 * so an entry crossing midnight is split across both days, and a running entry counts
 * up to `now`. Rows are pre-filtered to entries that actually overlap, so the overlap
 * is always positive.
 */

export const summaryRepository = {
  /** Seconds tracked per task within [start, end), with whether the task's timer is running. */
  perTaskWithin(userId: string, start: Date, end: Date, now: Date, db: DbClient = prisma) {
    return db.$queryRaw<{ taskId: string; seconds: number; isRunning: boolean }[]>`
      SELECT task_id AS "taskId",
             FLOOR(SUM(EXTRACT(EPOCH FROM (
               LEAST(COALESCE(end_time, ${now}::timestamptz), ${end}::timestamptz)
               - GREATEST(start_time, ${start}::timestamptz)
             ))))::float8 AS seconds,
             BOOL_OR(end_time IS NULL) AS "isRunning"
      FROM time_logs
      WHERE user_id = ${userId}::uuid
        AND start_time < ${end}::timestamptz
        AND COALESCE(end_time, ${now}::timestamptz) > ${start}::timestamptz
      GROUP BY task_id`;
  },

  /** Total seconds for each given day (zero-filled), in the order given. */
  async totalsPerDay(userId: string, days: LocalDayRange[], now: Date, db: DbClient = prisma) {
    const rows = await db.$queryRaw<{ idx: number; seconds: number }[]>`
      SELECT d.idx::int AS idx,
             -- FILTER matters: on days with no entries the LEFT JOIN yields NULLs, and
             -- LEAST/GREATEST ignore NULL arguments, which would count the whole day.
             COALESCE(FLOOR(SUM(EXTRACT(EPOCH FROM (
               LEAST(COALESCE(l.end_time, ${now}::timestamptz), d.day_end)
               - GREATEST(l.start_time, d.day_start)
             ))) FILTER (WHERE l.id IS NOT NULL)), 0)::float8 AS seconds
      FROM unnest(
             ${days.map((d) => d.start.toISOString())}::timestamptz[],
             ${days.map((d) => d.end.toISOString())}::timestamptz[]
           ) WITH ORDINALITY AS d(day_start, day_end, idx)
      LEFT JOIN time_logs l
        ON l.user_id = ${userId}::uuid
       AND l.start_time < d.day_end
       AND COALESCE(l.end_time, ${now}::timestamptz) > d.day_start
      GROUP BY d.idx
      ORDER BY d.idx`;
    return days.map((day, i) => ({ date: day.date, seconds: Math.max(0, rows[i]?.seconds ?? 0) }));
  },
};
