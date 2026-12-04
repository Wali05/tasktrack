import { Prisma, type TaskStatus } from "../generated/prisma/client.js";
import { prisma, type DbClient } from "../db/prisma.js";

/*
 * Every function takes the owner's userId and puts it in the WHERE clause, so a task
 * belonging to someone else is indistinguishable from one that doesn't exist.
 */

export const taskSelect = {
  id: true,
  title: true,
  description: true,
  naturalLanguageInput: true,
  status: true,
  completedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

export type TaskRecord = Prisma.TaskGetPayload<{ select: typeof taskSelect }>;

export interface TaskCreateData {
  title: string;
  description: string | null;
  naturalLanguageInput: string;
}

export interface TaskUpdateData {
  title?: string;
  description?: string | null;
  status?: TaskStatus;
  completedAt?: Date | null;
}

export const taskRepository = {
  list(userId: string, status: TaskStatus | undefined, db: DbClient = prisma): Promise<TaskRecord[]> {
    return db.task.findMany({
      where: { userId, ...(status && { status }) },
      select: taskSelect,
      orderBy: { createdAt: "desc" },
    });
  },

  findOwned(userId: string, id: string, db: DbClient = prisma): Promise<TaskRecord | null> {
    return db.task.findFirst({ where: { id, userId }, select: taskSelect });
  },

  findManyOwned(userId: string, ids: string[], db: DbClient = prisma) {
    return db.task.findMany({ where: { userId, id: { in: ids } }, select: { id: true, title: true, status: true } });
  },

  /**
   * Locks the task row for the rest of the transaction (SELECT ... FOR UPDATE) so that
   * timer start, timer stop and status changes on the same task are serialised.
   * Returns null if the task doesn't exist or isn't owned by userId.
   */
  async lockOwned(tx: DbClient, userId: string, id: string): Promise<{ id: string; status: TaskStatus } | null> {
    const rows = await tx.$queryRaw<{ id: string; status: TaskStatus }[]>`
      SELECT id, status::text AS status
      FROM tasks
      WHERE id = ${id}::uuid AND user_id = ${userId}::uuid
      FOR UPDATE`;
    return rows[0] ?? null;
  },

  create(userId: string, data: TaskCreateData, db: DbClient = prisma): Promise<TaskRecord> {
    return db.task.create({ data: { ...data, userId }, select: taskSelect });
  },

  /** Returns null when no task with this id is owned by userId. */
  async update(userId: string, id: string, data: TaskUpdateData, db: DbClient = prisma): Promise<TaskRecord | null> {
    try {
      return await db.task.update({ where: { id, userId }, data, select: taskSelect });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2025") return null;
      throw err;
    }
  },

  /** Deletes the task (its time logs cascade). Returns false if not found/not owned. */
  async delete(userId: string, id: string, db: DbClient = prisma): Promise<boolean> {
    const { count } = await db.task.deleteMany({ where: { id, userId } });
    return count > 0;
  },

  listCompletedBetween(userId: string, start: Date, end: Date, db: DbClient = prisma) {
    return db.task.findMany({
      where: { userId, status: "COMPLETED", completedAt: { gte: start, lt: end } },
      select: { id: true, title: true, completedAt: true },
      orderBy: { completedAt: "asc" },
    });
  },

  listOpen(userId: string, db: DbClient = prisma) {
    return db.task.findMany({
      where: { userId, status: { in: ["PENDING", "IN_PROGRESS"] } },
      select: { id: true, title: true, status: true, createdAt: true },
      orderBy: { createdAt: "asc" },
    });
  },

  /**
   * Tracked whole seconds per task: `total` counts a running entry up to `now`,
   * `stopped` counts finished entries only (clients add live elapsed time to it).
   */
  async trackedSeconds(
    userId: string,
    taskIds: string[],
    now: Date,
    db: DbClient = prisma,
  ): Promise<Map<string, { total: number; stopped: number }>> {
    if (taskIds.length === 0) return new Map();
    // Running entries count up to `now`, never negatively (a timer started after `now`
    // was captured contributes 0). Summed in ms, floored once per task.
    const rows = await db.$queryRaw<{ taskId: string; total: number; stopped: number }[]>`
      SELECT task_id AS "taskId",
             FLOOR(SUM(GREATEST(EXTRACT(EPOCH FROM (COALESCE(end_time, ${now}::timestamptz) - start_time)), 0) * 1000) / 1000)::float8 AS total,
             COALESCE(FLOOR(SUM(EXTRACT(EPOCH FROM (end_time - start_time)) * 1000) FILTER (WHERE end_time IS NOT NULL) / 1000), 0)::float8 AS stopped
      FROM time_logs
      WHERE user_id = ${userId}::uuid AND task_id = ANY(${taskIds}::uuid[])
      GROUP BY task_id`;
    return new Map(rows.map((r) => [r.taskId, { total: Math.max(0, r.total), stopped: Math.max(0, r.stopped) }]));
  },
};
