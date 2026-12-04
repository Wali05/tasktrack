/* Mirrors the API's JSON responses. Dates arrive as ISO 8601 strings. */

export type TaskStatus = "PENDING" | "IN_PROGRESS" | "COMPLETED";

export const TASK_STATUSES: readonly TaskStatus[] = ["PENDING", "IN_PROGRESS", "COMPLETED"];

export const STATUS_LABEL: Record<TaskStatus, string> = {
  PENDING: "Pending",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
};

export interface User {
  id: string;
  email: string;
  name: string;
  createdAt: string;
}

export interface Task {
  id: string;
  title: string;
  description: string | null;
  naturalLanguageInput: string;
  status: TaskStatus;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  totalSeconds: number;
  /** Time from stopped entries only; live total adds the running timer's elapsed time. */
  stoppedSeconds: number;
  isRunning: boolean;
  runningTimer: { id: string; startTime: string } | null;
}

export interface TimeLog {
  id: string;
  taskId: string;
  startTime: string;
  endTime: string | null;
  isRunning: boolean;
  durationSeconds: number | null;
}

export interface RunningTimer extends TimeLog {
  task: { id: string; title: string; status: TaskStatus };
}

export interface TaskSuggestion {
  title: string;
  description: string | null;
  summary: string | null;
  checklist: string[];
  aiUsed: boolean;
  fallbackReason?: string;
}

export interface DailySummary {
  date: string;
  timezone: string;
  dayStart: string;
  dayEnd: string;
  generatedAt: string;
  totalSeconds: number;
  tasksWorkedOn: { id: string; title: string; status: TaskStatus; seconds: number; isRunning: boolean }[];
  tasksCompleted: { id: string; title: string; completedAt: string }[];
  openTasks: { id: string; title: string; status: TaskStatus; createdAt: string }[];
}

export interface WeeklySummary {
  timezone: string;
  generatedAt: string;
  days: { date: string; seconds: number }[];
  totalSeconds: number;
}
