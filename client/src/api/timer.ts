import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api.ts";
import { withServerTime } from "../lib/serverClock.ts";
import type { RunningTimer, Task, TaskStatus, TimeLog } from "../lib/types.ts";
import { queryKeys } from "./keys.ts";
import { invalidateTracking, queryClient } from "./queryClient.ts";

/** The user's running timer (restored from the server on load and whenever the window regains focus). */
export function useCurrentTimer() {
  return useQuery({
    queryKey: queryKeys.currentTimer,
    queryFn: async ({ signal }) =>
      (await withServerTime(() => api.get<{ runningTimer: RunningTimer | null; serverTime: string }>("/timer/current", signal)))
        .runningTimer,
    // Another tab or device may start/stop timers; check now and then.
    refetchInterval: 60_000,
  });
}

/** Applies `fn` to every cached copy of a task (lists and detail). */
function patchCachedTask(taskId: string, fn: (task: Task) => Task) {
  queryClient.setQueriesData<Task[]>({ queryKey: queryKeys.taskLists }, (list) =>
    list?.map((t) => (t.id === taskId ? fn(t) : t)),
  );
  queryClient.setQueryData<Task>(queryKeys.task(taskId), (t) => (t ? fn(t) : t));
}

/*
 * startTimer/stopTimer are used as mutationFns (see TimerContext), so their errors pass
 * through the shared MutationCache handler: a 401 signs the user out like any other.
 */
export async function startTimer(task: { id: string; title: string }): Promise<void> {
  const { timeLog, taskStatus } = await withServerTime(() =>
    api.post<{ timeLog: TimeLog; taskStatus: TaskStatus; serverTime: string }>(`/tasks/${task.id}/timer/start`),
  );
  // Show the running state immediately; the refetch below confirms it.
  const running: RunningTimer = { ...timeLog, task: { id: task.id, title: task.title, status: taskStatus } };
  queryClient.setQueryData(queryKeys.currentTimer, running);
  patchCachedTask(task.id, (t) => ({
    ...t,
    status: taskStatus,
    isRunning: true,
    runningTimer: { id: timeLog.id, startTime: timeLog.startTime },
  }));
  await invalidateTracking();
}

export async function stopTimer(taskId: string): Promise<void> {
  const { timeLog } = await withServerTime(() =>
    api.post<{ timeLog: TimeLog; serverTime: string }>(`/tasks/${taskId}/timer/stop`),
  );
  // Fold the finished entry into the cached total so the displayed time doesn't dip
  // while the refetch is in flight.
  queryClient.setQueryData(queryKeys.currentTimer, null);
  patchCachedTask(taskId, (t) => ({
    ...t,
    isRunning: false,
    runningTimer: null,
    stoppedSeconds: t.stoppedSeconds + (timeLog.durationSeconds ?? 0),
  }));
  await invalidateTracking();
}
