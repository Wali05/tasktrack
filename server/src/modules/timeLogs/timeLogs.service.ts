import { Prisma } from "../../generated/prisma/client.js";
import { withTransaction } from "../../db/prisma.js";
import { ConflictError, NotFoundError, ValidationError, type FieldErrors } from "../../lib/errors.js";
import { taskRepository } from "../../repositories/task.repository.js";
import { timeLogRepository, type TimeLogRecord } from "../../repositories/timeLog.repository.js";
import { toRunningTimerDto, toTimeLogDto, type RunningTimerDto, type TimeLogDto } from "./timeLog.dto.js";
import type { UpdateTimeLogInput } from "./timeLogs.schemas.js";

export const MAX_ENTRY_MS = 24 * 60 * 60 * 1000;

const TASK_NOT_FOUND = "Task not found";
const TIME_LOG_NOT_FOUND = "Time log not found";

/** 409 carrying the running entry so the client can offer to switch to the new task. */
function timerAlreadyRunning(running: RunningTimerDto | null, sameTask: boolean): ConflictError {
  return new ConflictError(
    sameTask ? "A timer is already running for this task" : "Another timer is already running",
    "TIMER_ALREADY_RUNNING",
    { runningTimer: running },
  );
}

function isUniqueViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
}

export const timeLogsService = {
  /** Starts a timer on the task, stamped with the server's clock. */
  async start(userId: string, taskId: string): Promise<{ timeLog: TimeLogDto; taskStatus: string }> {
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

        const log = await timeLogRepository.createRunning({ userId, taskId, startTime: new Date() }, tx);

        let taskStatus: string = task.status;
        if (task.status === "PENDING") {
          await taskRepository.update(userId, taskId, { status: "IN_PROGRESS" }, tx);
          taskStatus = "IN_PROGRESS";
        }
        return { timeLog: toTimeLogDto(log), taskStatus };
      });
    } catch (err) {
      // A concurrent start (on another task) won the race between our check and insert:
      // the partial unique index rejected ours. Report it like the normal conflict.
      if (isUniqueViolation(err)) {
        const running = await timeLogRepository.findRunning(userId);
        throw timerAlreadyRunning(running ? toRunningTimerDto(running) : null, running?.taskId === taskId);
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
    const existing = await timeLogRepository.findOwned(userId, id);
    if (!existing) throw new NotFoundError(TIME_LOG_NOT_FOUND);
    if (existing.endTime === null) {
      throw new ConflictError("A running entry cannot be edited; stop the timer first", "TIMER_RUNNING");
    }

    const startTime = input.startTime ?? existing.startTime;
    const endTime = input.endTime ?? existing.endTime;
    const fields: FieldErrors = {};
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

    // Matches stopped entries only, so this can never touch a running timer.
    if (!(await timeLogRepository.updateStopped(userId, id, { startTime, endTime }))) {
      throw new NotFoundError(TIME_LOG_NOT_FOUND);
    }
    const updated: TimeLogRecord = { ...existing, startTime, endTime };
    return toTimeLogDto(updated);
  },

  async delete(userId: string, id: string): Promise<void> {
    if (await timeLogRepository.deleteStopped(userId, id)) return;
    // Nothing deleted: distinguish "running" (409) from "missing or not yours" (404).
    const existing = await timeLogRepository.findOwned(userId, id);
    if (existing) throw new ConflictError("A running entry cannot be deleted; stop the timer first", "TIMER_RUNNING");
    throw new NotFoundError(TIME_LOG_NOT_FOUND);
  },
};
