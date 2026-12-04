import { prisma, type DbClient } from "../db/prisma.js";
import type { LocalDayRange } from "../lib/timezone.js";

/*
 * Day boundaries arrive as UTC instants (see lib/timezone.ts). Each entry contributes
 * only its positive intersection with the window [day_start, LEAST(day_end, now)):
 *
 *   upper   = LEAST(COALESCE(end_time, now), day_end, now)
 *   lower   = GREATEST(start_time, day_start)
 *   overlap = upper - lower, counted only when upper > lower
 *
 * So an entry crossing midnight is split across both days, a running entry counts up
 * to `now`, and an entry starting after the captured `now` (e.g. a timer started while
 * this query was being prepared) contributes nothing rather than a negative amount.
 *
 * Results are in milliseconds (timestamps have ms precision, so these are exact
 * integers). Callers sum milliseconds and floor to seconds once, so the daily and
 * weekly views report identical totals for the same day.
 */

export const summaryRepository = {
  /** Milliseconds tracked per task within [start, end) up to `now`, with whether the task's timer is running. */
  perTaskWithinMs(userId: string, start: Date, end: Date, now: Date, db: DbClient = prisma) {
    return db.$queryRaw<{ taskId: string; ms: number; isRunning: boolean }[]>`
      WITH bounded AS (
        SELECT task_id,
               end_time IS NULL AS running,
               LEAST(COALESCE(end_time, ${now}::timestamptz), ${end}::timestamptz, ${now}::timestamptz) AS upper,
               GREATEST(start_time, ${start}::timestamptz) AS lower
        FROM time_logs
        WHERE user_id = ${userId}::uuid
          AND start_time < LEAST(${end}::timestamptz, ${now}::timestamptz)
          AND (end_time IS NULL OR end_time > ${start}::timestamptz)
      )
      SELECT task_id AS "taskId",
             ROUND(SUM(EXTRACT(EPOCH FROM (upper - lower)) * 1000))::float8 AS ms,
             BOOL_OR(running) AS "isRunning"
      FROM bounded
      WHERE upper > lower
      GROUP BY task_id`;
  },

  /** Total milliseconds for each given day (zero-filled), in the order given. */
  async totalsPerDayMs(userId: string, days: LocalDayRange[], now: Date, db: DbClient = prisma) {
    const rows = await db.$queryRaw<{ idx: number; ms: number }[]>`
      WITH d AS (
        SELECT * FROM unnest(
          ${days.map((x) => x.start.toISOString())}::timestamptz[],
          ${days.map((x) => x.end.toISOString())}::timestamptz[]
        ) WITH ORDINALITY AS d(day_start, day_end, idx)
      ),
      bounded AS (
        SELECT d.idx,
               LEAST(COALESCE(l.end_time, ${now}::timestamptz), d.day_end, ${now}::timestamptz) AS upper,
               GREATEST(l.start_time, d.day_start) AS lower
        FROM d
        JOIN time_logs l
          ON l.user_id = ${userId}::uuid
         AND l.start_time < LEAST(d.day_end, ${now}::timestamptz)
         AND (l.end_time IS NULL OR l.end_time > d.day_start)
      )
      SELECT d.idx::int AS idx,
             COALESCE(ROUND(SUM(EXTRACT(EPOCH FROM (b.upper - b.lower)) * 1000) FILTER (WHERE b.upper > b.lower)), 0)::float8 AS ms
      FROM d
      LEFT JOIN bounded b ON b.idx = d.idx
      GROUP BY d.idx
      ORDER BY d.idx`;
    return days.map((day, i) => ({ date: day.date, ms: rows[i]?.ms ?? 0 }));
  },
};
