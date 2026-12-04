import type { Prisma } from "../generated/prisma/client.js";
import { prisma, type DbClient } from "../db/prisma.js";

/* As with tasks, every query is scoped by userId in the WHERE clause. */

export const timeLogSelect = {
  id: true,
  taskId: true,
  startTime: true,
  endTime: true,
  createdAt: true,
} as const;

export const timeLogWithTaskSelect = {
  ...timeLogSelect,
  task: { select: { id: true, title: true, status: true } },
} as const;

export type TimeLogRecord = Prisma.TimeLogGetPayload<{ select: typeof timeLogSelect }>;
export type TimeLogWithTask = Prisma.TimeLogGetPayload<{ select: typeof timeLogWithTaskSelect }>;

export const timeLogRepository = {
  /** The user's single running entry (guaranteed unique by time_logs_one_running_per_user). */
  findRunning(userId: string, db: DbClient = prisma): Promise<TimeLogWithTask | null> {
    return db.timeLog.findFirst({ where: { userId, endTime: null }, select: timeLogWithTaskSelect });
  },

  findRunningForTask(userId: string, taskId: string, db: DbClient = prisma): Promise<TimeLogRecord | null> {
    return db.timeLog.findFirst({ where: { userId, taskId, endTime: null }, select: timeLogSelect });
  },

  findOwned(userId: string, id: string, db: DbClient = prisma): Promise<TimeLogRecord | null> {
    return db.timeLog.findFirst({ where: { id, userId }, select: timeLogSelect });
  },

  listForTask(userId: string, taskId: string, db: DbClient = prisma): Promise<TimeLogRecord[]> {
    return db.timeLog.findMany({ where: { userId, taskId }, select: timeLogSelect, orderBy: { startTime: "desc" } });
  },

  /** Throws P2002 if the user already has a running entry (partial unique index). */
  createRunning(data: { userId: string; taskId: string; startTime: Date }, db: DbClient = prisma): Promise<TimeLogRecord> {
    return db.timeLog.create({ data: { ...data, endTime: null }, select: timeLogSelect });
  },

  /** Stops the entry only if it is still running; returns whether it did. */
  async stop(userId: string, id: string, endTime: Date, db: DbClient = prisma): Promise<boolean> {
    const { count } = await db.timeLog.updateMany({ where: { id, userId, endTime: null }, data: { endTime } });
    return count > 0;
  },

  /** Stops the task's running entry, if any (used when a task is completed). */
  async stopRunningForTask(userId: string, taskId: string, endTime: Date, db: DbClient = prisma): Promise<number> {
    const { count } = await db.timeLog.updateMany({ where: { userId, taskId, endTime: null }, data: { endTime } });
    return count;
  },

  /**
   * Locks the entry row for the rest of the transaction (SELECT ... FOR UPDATE), so
   * concurrent edits of the same entry are applied one after the other, each seeing the
   * previous one's result. Null if it doesn't exist or isn't owned by userId.
   */
  async lockOwned(tx: DbClient, userId: string, id: string): Promise<TimeLogRecord | null> {
    const rows = await tx.$queryRaw<TimeLogRecord[]>`
      SELECT id, task_id AS "taskId", start_time AS "startTime", end_time AS "endTime", created_at AS "createdAt"
      FROM time_logs
      WHERE id = ${id}::uuid AND user_id = ${userId}::uuid
      FOR UPDATE`;
    return rows[0] ?? null;
  },

  /**
   * The user's entries (other than `excludeId`) overlapping [start, end); a running entry
   * is open-ended. Mirrors the time_logs_no_overlap constraint, to explain a conflict.
   */
  findOverlapping(userId: string, start: Date, end: Date | null, excludeId?: string, db: DbClient = prisma) {
    return db.timeLog.findMany({
      where: {
        userId,
        ...(excludeId && { id: { not: excludeId } }),
        ...(end && { startTime: { lt: end } }),
        OR: [{ endTime: null }, { endTime: { gt: start } }],
      },
      select: timeLogWithTaskSelect,
      orderBy: { startTime: "asc" },
      take: 1,
    });
  },

  /** Updates a stopped entry; running entries are never matched. Returns whether a row changed. */
  async updateStopped(
    userId: string,
    id: string,
    data: { startTime: Date; endTime: Date },
    db: DbClient = prisma,
  ): Promise<boolean> {
    const { count } = await db.timeLog.updateMany({ where: { id, userId, endTime: { not: null } }, data });
    return count > 0;
  },

  /** Deletes a stopped entry; running entries are never matched. Returns whether a row was deleted. */
  async deleteStopped(userId: string, id: string, db: DbClient = prisma): Promise<boolean> {
    const { count } = await db.timeLog.deleteMany({ where: { id, userId, endTime: { not: null } } });
    return count > 0;
  },
};
