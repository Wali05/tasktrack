import { withTransaction } from "../../db/prisma.js";
import { NotFoundError } from "../../lib/errors.js";
import type { TaskStatus } from "../../generated/prisma/enums.js";
import { taskRepository, type TaskRecord, type TaskUpdateData } from "../../repositories/task.repository.js";
import { timeLogRepository } from "../../repositories/timeLog.repository.js";
import type { CreateTaskInput, UpdateTaskInput } from "./tasks.schemas.js";
import { taskSuggestionService, type TaskSuggestion } from "./taskSuggestion.service.js";
import { tidyInput } from "./taskText.js";

export interface TaskDto extends TaskRecord {
  /** All tracked time in whole seconds, including a running entry up to the response time. */
  totalSeconds: number;
  /** Time from stopped entries only. Live total = stoppedSeconds + (now - runningTimer.startTime). */
  stoppedSeconds: number;
  isRunning: boolean;
  runningTimer: { id: string; startTime: Date } | null;
}

const TASK_NOT_FOUND = "Task not found";

/** Attaches tracked totals and running state to tasks (two queries regardless of count). */
async function withTracking(userId: string, tasks: TaskRecord[]): Promise<TaskDto[]> {
  const now = new Date();
  const [totals, running] = await Promise.all([
    taskRepository.trackedSeconds(userId, tasks.map((t) => t.id), now),
    timeLogRepository.findRunning(userId),
  ]);
  return tasks.map((task) => {
    const isRunning = running?.taskId === task.id;
    return {
      ...task,
      totalSeconds: totals.get(task.id)?.total ?? 0,
      stoppedSeconds: totals.get(task.id)?.stopped ?? 0,
      isRunning,
      runningTimer: isRunning && running ? { id: running.id, startTime: running.startTime } : null,
    };
  });
}

async function withTrackingOne(userId: string, task: TaskRecord): Promise<TaskDto> {
  const [dto] = await withTracking(userId, [task]);
  return dto!;
}

export const tasksService = {
  async list(userId: string, status: TaskStatus | undefined): Promise<TaskDto[]> {
    return withTracking(userId, await taskRepository.list(userId, status));
  },

  async get(userId: string, id: string): Promise<TaskDto> {
    const task = await taskRepository.findOwned(userId, id);
    if (!task) throw new NotFoundError(TASK_NOT_FOUND);
    return withTrackingOne(userId, task);
  },

  async create(userId: string, input: CreateTaskInput): Promise<TaskDto> {
    const tidy = input.title === undefined ? tidyInput(input.naturalLanguageInput) : null;
    const task = await taskRepository.create(userId, {
      naturalLanguageInput: input.naturalLanguageInput,
      title: input.title ?? tidy!.title,
      description: input.description !== undefined ? input.description : (tidy?.description ?? null),
    });
    return withTrackingOne(userId, task);
  },

  async update(userId: string, id: string, input: UpdateTaskInput): Promise<TaskDto> {
    const task = await withTransaction(async (tx) => {
      // Row lock serialises this with timer start/stop on the same task, so a timer can't
      // start on a task that is concurrently being completed.
      const current = await taskRepository.lockOwned(tx, userId, id);
      if (!current) throw new NotFoundError(TASK_NOT_FOUND);

      const data: TaskUpdateData = {};
      if (input.title !== undefined) data.title = input.title;
      if (input.description !== undefined) data.description = input.description;

      if (input.status !== undefined && input.status !== current.status) {
        data.status = input.status;
        if (input.status === "COMPLETED") {
          const now = new Date();
          data.completedAt = now;
          // Completing a task stops its running timer.
          await timeLogRepository.stopRunningForTask(userId, id, now, tx);
        } else if (current.status === "COMPLETED") {
          data.completedAt = null; // reopened
        }
      }

      const updated = await taskRepository.update(userId, id, data, tx);
      if (!updated) throw new NotFoundError(TASK_NOT_FOUND);
      return updated;
    });
    return withTrackingOne(userId, task);
  },

  async delete(userId: string, id: string): Promise<void> {
    if (!(await taskRepository.delete(userId, id))) throw new NotFoundError(TASK_NOT_FOUND);
  },

  suggest(naturalLanguageInput: string): Promise<TaskSuggestion> {
    return taskSuggestionService.suggest(naturalLanguageInput);
  },
};
