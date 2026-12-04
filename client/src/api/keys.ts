import type { TaskStatus } from "../lib/types.ts";

export const queryKeys = {
  me: ["me"] as const,
  tasks: ["tasks"] as const,
  taskList: (status: TaskStatus | "ALL") => ["tasks", "list", status] as const,
  taskLists: ["tasks", "list"] as const,
  task: (id: string) => ["tasks", "detail", id] as const,
  currentTimer: ["timer", "current"] as const,
  timeLogs: (taskId: string) => ["timeLogs", taskId] as const,
  allTimeLogs: ["timeLogs"] as const,
  summary: ["summary"] as const,
  daily: (tz: string) => ["summary", "daily", tz] as const,
  weekly: (tz: string) => ["summary", "weekly", tz] as const,
};
