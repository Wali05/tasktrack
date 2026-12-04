import { withTransaction } from "../../db/prisma.js";
import { isExclusionViolation, isTransactionWriteConflict, isUniqueViolation } from "../../lib/dbErrors.js";
import { ConflictError, createFieldErrors, NotFoundError, ValidationError } from "../../lib/errors.js";
import { taskRepository } from "../../repositories/task.repository.js";
import { timeLogRepository } from "../../repositories/timeLog.repository.js";
import { toRunningTimerDto, toTimeLogDto, type RunningTimerDto, type TimeLogDto } from "./timeLog.dto.js";
import type { UpdateTimeLogInput } from "./timeLogs.schemas.js";

export const MAX_ENTRY_MS = 24 * 60 * 60 * 1000;

const TASK_NOT_FOUND = "Task not found";
const TIME_LOG_NOT_FOUND = "Time log not found";
const MAX_EDIT_ATTEMPTS = 3;

/** 409 carrying the running entry so the client can offer to switch to the new task. */
function timerAlreadyRunning(running: RunningTimerDto | null, sameTask: boolean): ConflictError {
  return new ConflictError(
    sameTask ? "A timer is already running for this task" : "Another timer is already running",
    "TIMER_ALREADY_RUNNING",
    { runningTimer: running },
  );
}

/** 409 naming the entry that the requested range would overlap. */
async function overlapConflict(userId: string, start: Date, end: Date | null, excludeId?: string): Promise<ConflictError> {
  const other = await timeLogRepository.findOverlapping(userId, start, end, excludeId);
  return new ConflictError(
    other
      ? `This would overlap your ${other.endTime ? "time entry" : "running timer"} on “${other.task.title}”. Time entries can't overlap.`
      : "This would overlap another of your time entries. Time entries can't overlap.",
    "TIME_LOG_OVERLAP",
    { conflictingEntry: other ? toRunningTimerDto(other) : null },
  );
}

export const timeLogsService = {
  /** Starts a timer on the task, stamped with the server's clock. */
  async start(userId: string, taskId: string): Promise<{ timeLog: TimeLogDto; taskStatus: string }> {
    let startTime: Date | undefined;
    try {
      return await withTransaction(async (tx) => {
        const task = await taskRepository.lockOwned(tx, userId, taskId);
        if (!task) throw new NotFoundError(TASK_NOT_FOUND);
        if (task.status === "COMPLETED") {
          throw new ConflictError("Cannot start a timer on a completed task; reopen it first", "TASK_COMPLETED");
        }

        // Fast path for the common case; the partial unique index is the real guarantee.
        const running = await timeLogRepository.findRunning(userId, tx);
        if (running) throw timerAlreadyRunning(toRunningTimerDto(running), running.taskId === taskId);

        startTime = new Date();
        const log = await timeLogRepository.createRunning({ userId, taskId, startTime }, tx);

        let taskStatus: string = task.status;
        if (task.status === "PENDING") {
          await taskRepository.update(userId, taskId, { status: "IN_PROGRESS" }, tx);
          taskStatus = "IN_PROGRESS";
        }
        return { timeLog: toTimeLogDto(log), taskStatus };
      });
    } catch (err) {
      // A concurrent start won the race between our check and insert: the database
      // rejected ours via the one-running-timer index or the no-overlap constraint
      // (whichever Postgres checks first). Report it like the normal conflict.
      const uniqueViolation = isUniqueViolation(err);
      if (startTime && (uniqueViolation || isExclusionViolation(err))) {
        const running = await timeLogRepository.findRunning(userId);
        if (running || uniqueViolation) {
          throw timerAlreadyRunning(running ? toRunningTimerDto(running) : null, running?.taskId === taskId);
        }
        throw await overlapConflict(userId, startTime, null);
      }
      throw err;
    }
  },

  /** Stops the task's running timer, stamped with the server's clock. */
  async stop(userId: string, taskId: string): Promise<TimeLogDto> {
    return withTransaction(async (tx) => {
      const task = await taskRepository.lockOwned(tx, userId, taskId);
      if (!task) throw new NotFoundError(TASK_NOT_FOUND);

      const running = await timeLogRepository.findRunningForTask(userId, taskId, tx);
      if (!running) throw new ConflictError("No timer is running for this task", "NO_RUNNING_TIMER");

      const endTime = new Date();
      if (!(await timeLogRepository.stop(userId, running.id, endTime, tx))) {
        throw new ConflictError("No timer is running for this task", "NO_RUNNING_TIMER");
      }
      return toTimeLogDto({ ...running, endTime });
    });
  },

  async current(userId: string): Promise<RunningTimerDto | null> {
    const running = await timeLogRepository.findRunning(userId);
    return running ? toRunningTimerDto(running) : null;
  },

  async listForTask(userId: string, taskId: string): Promise<TimeLogDto[]> {
    if (!(await taskRepository.findOwned(userId, taskId))) throw new NotFoundError(TASK_NOT_FOUND);
    return (await timeLogRepository.listForTask(userId, taskId)).map(toTimeLogDto);
  },

  async update(userId: string, id: string, input: UpdateTimeLogInput): Promise<TimeLogDto> {
    for (let attempt = 1; ; attempt++) {
      let requested: { startTime: Date; endTime: Date } | undefined;
      try {
        return await withTransaction(async (tx) => {
          // Lock first, then read: a concurrent edit of the other bound waits here and then
          // merges with this one's committed result instead of overwriting it.
          const existing = await timeLogRepository.lockOwned(tx, userId, id);
          if (!existing) throw new NotFoundError(TIME_LOG_NOT_FOUND);
          if (existing.endTime === null) {
            throw new ConflictError("A running entry cannot be edited; stop the timer first", "TIMER_RUNNING");
          }

          const startTime = input.startTime ?? existing.startTime;
          const endTime = input.endTime ?? existing.endTime;
          const fields = createFieldErrors();
          const field = input.endTime ? "endTime" : "startTime";
          if (endTime.getTime() <= startTime.getTime()) {
            fields[field] = ["End time must be after start time"];
          } else if (endTime.getTime() - startTime.getTime() > MAX_ENTRY_MS) {
            fields[field] = ["An entry cannot be longer than 24 hours"];
          }
          if (endTime.getTime() > Date.now()) {
            (fields.endTime ??= []).push("End time cannot be in the future");
          }
          if (Object.keys(fields).length > 0) throw new ValidationError(fields);

          requested = { startTime, endTime };
          // The time_logs_no_overlap constraint also covers the running entry.
          await timeLogRepository.updateStopped(userId, id, requested, tx);
          return toTimeLogDto({ ...existing, ...requested });
        });
      } catch (err) {
        // Competing edits can deadlock in the exclusion constraint. Retry from a fresh
        // transaction so PostgreSQL can check the range against the committed winner.
        if (attempt < MAX_EDIT_ATTEMPTS && isTransactionWriteConflict(err)) continue;
        if (requested && isExclusionViolation(err)) {
          throw await overlapConflict(userId, requested.startTime, requested.endTime, id);
        }
        throw err;
      }
    }
  },

  async delete(userId: string, id: string): Promise<void> {
    if (await timeLogRepository.deleteStopped(userId, id)) return;
    // Nothing deleted: distinguish "running" (409) from "missing or not yours" (404).
    const existing = await timeLogRepository.findOwned(userId, id);
    if (existing) throw new ConflictError("A running entry cannot be deleted; stop the timer first", "TIMER_RUNNING");
    throw new NotFoundError(TIME_LOG_NOT_FOUND);
  },
};
