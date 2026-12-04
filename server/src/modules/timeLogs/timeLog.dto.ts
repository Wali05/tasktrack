import type { TimeLogRecord, TimeLogWithTask } from "../../repositories/timeLog.repository.js";

export interface TimeLogDto {
  id: string;
  taskId: string;
  startTime: Date;
  endTime: Date | null;
  isRunning: boolean;
  /** Whole seconds for stopped entries; null while running (client computes from startTime). */
  durationSeconds: number | null;
}

export interface RunningTimerDto extends TimeLogDto {
  task: TimeLogWithTask["task"];
}

export function toTimeLogDto(log: TimeLogRecord): TimeLogDto {
  return {
    id: log.id,
    taskId: log.taskId,
    startTime: log.startTime,
    endTime: log.endTime,
    isRunning: log.endTime === null,
    durationSeconds: log.endTime ? Math.floor((log.endTime.getTime() - log.startTime.getTime()) / 1000) : null,
  };
}

export function toRunningTimerDto(log: TimeLogWithTask): RunningTimerDto {
  return { ...toTimeLogDto(log), task: log.task };
}
