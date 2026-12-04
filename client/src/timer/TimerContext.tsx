import { useMutation } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { queryKeys } from "../api/keys.ts";
import { invalidateTracking, isUnauthorized, queryClient } from "../api/queryClient.ts";
import { startTimer, stopTimer, useCurrentTimer } from "../api/timer.ts";
import { ConfirmDialog } from "../components/ui/ConfirmDialog.tsx";
import { errorMessage } from "../components/ui/States.tsx";
import { useToast } from "../components/ui/Toast.tsx";
import { ApiError } from "../lib/api.ts";
import type { RunningTimer } from "../lib/types.ts";

interface TaskRef {
  id: string;
  title: string;
}

interface TimerActions {
  start: (task: TaskRef) => Promise<void>;
  stop: (task: TaskRef) => Promise<void>;
  /** Task id whose start/stop request is in flight, for button spinners. */
  pendingTaskId: string | null;
}

const TimerContext = createContext<TimerActions | null>(null);

/** The running entry carried by a 409 TIMER_ALREADY_RUNNING (null if it has since stopped); undefined for any other error. */
function runningFromConflict(err: unknown): RunningTimer | null | undefined {
  if (!(err instanceof ApiError) || err.status !== 409 || err.code !== "TIMER_ALREADY_RUNNING") return undefined;
  const running = err.details?.runningTimer;
  return running && typeof running === "object" ? (running as RunningTimer) : null;
}

const isNoRunningTimer = (err: unknown) => err instanceof ApiError && err.code === "NO_RUNNING_TIMER";

/** Refetches what depends on these tasks' timers: lists, the tasks themselves, their entries, summaries. */
function invalidateTasks(taskIds: (string | undefined)[]) {
  void queryClient.invalidateQueries({ queryKey: queryKeys.taskLists });
  void queryClient.invalidateQueries({ queryKey: queryKeys.summary });
  for (const id of new Set(taskIds)) {
    if (!id) continue;
    void queryClient.invalidateQueries({ queryKey: queryKeys.task(id) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.timeLogs(id) });
  }
}

/**
 * Start/stop with the server's 409 handled as a choice: if another timer is running,
 * the user is offered "Stop X and start Y" instead of an error.
 *
 * Requests run as mutations, so errors pass through the shared MutationCache handler
 * (a 401 signs the user out and the protected page redirects to login).
 */
export function TimerProvider({ children }: { children: ReactNode }) {
  const toast = useToast();
  const { data: running } = useCurrentTimer();
  // mutateAsync is referentially stable, unlike the mutation result object.
  const { mutateAsync: startAsync } = useMutation({ mutationFn: startTimer });
  const { mutateAsync: stopAsync } = useMutation({ mutationFn: stopTimer });
  const [pendingTaskId, setPendingTaskId] = useState<string | null>(null);
  const [conflict, setConflict] = useState<{ wanted: TaskRef; running: RunningTimer } | null>(null);
  const [switching, setSwitching] = useState(false);
  const [switchError, setSwitchError] = useState<string>();

  /** Shows the switch dialog, unless the running timer is already the one the user wants. */
  const showConflict = useCallback(async (wanted: TaskRef, current: RunningTimer | null) => {
    if (current && current.taskId !== wanted.id) {
      setSwitchError(undefined);
      setConflict({ wanted, running: current });
      return;
    }
    // Already running for this task (e.g. started in another tab), or the other timer
    // stopped in the meantime: nothing to ask, just resync with the server.
    setConflict(null);
    await invalidateTracking();
  }, []);

  // The current-timer query is polled (and refetched on focus). When its running entry
  // changes or disappears without this tab doing it, e.g. stopped on another device,
  // refresh the affected tasks so totals and entry lists don't go stale.
  const previous = useRef<{ id: string; taskId: string } | null | undefined>(undefined);
  useEffect(() => {
    if (running === undefined) return; // not loaded yet
    const current = running ? { id: running.id, taskId: running.taskId } : null;
    const before = previous.current;
    previous.current = current;
    if (before === undefined || before?.id === current?.id) return;
    invalidateTasks([before?.taskId, current?.taskId]);
  }, [running]);

  // Keep an open switch dialog truthful when the running timer changes underneath it.
  useEffect(() => {
    if (!conflict || running === undefined || running === null) return;
    if (running.taskId === conflict.wanted.id) setConflict(null);
    else if (running.id !== conflict.running.id) setConflict({ wanted: conflict.wanted, running });
  }, [running, conflict]);

  const start = useCallback(
    async (task: TaskRef) => {
      setPendingTaskId(task.id);
      try {
        await startAsync(task);
      } catch (err) {
        if (isUnauthorized(err)) return; // signed out; the route guard redirects
        const current = runningFromConflict(err);
        if (current === undefined) toast(errorMessage(err, "Couldn't start the timer."), "error");
        else await showConflict(task, current);
      } finally {
        setPendingTaskId(null);
      }
    },
    [startAsync, showConflict, toast],
  );

  const stop = useCallback(
    async (task: TaskRef) => {
      setPendingTaskId(task.id);
      try {
        await stopAsync(task.id);
      } catch (err) {
        if (isUnauthorized(err)) return;
        if (isNoRunningTimer(err)) await invalidateTracking(); // stopped elsewhere; resync
        else toast(errorMessage(err, "Couldn't stop the timer."), "error");
      } finally {
        setPendingTaskId(null);
      }
    },
    [stopAsync, toast],
  );

  const confirmSwitch = async () => {
    if (!conflict) return;
    const { wanted, running: other } = conflict;
    setSwitching(true);
    setSwitchError(undefined);
    try {
      try {
        await stopAsync(other.taskId);
      } catch (err) {
        // Already stopped elsewhere is fine; anything else aborts the switch.
        if (!isNoRunningTimer(err)) throw err;
      }
      await startAsync(wanted);
      setConflict(null);
    } catch (err) {
      if (isUnauthorized(err)) return setConflict(null);
      const current = runningFromConflict(err);
      if (current !== undefined) {
        // Someone started a timer between our stop and start.
        await showConflict(wanted, current);
        if (current && current.taskId !== wanted.id) setSwitchError(`“${current.task.title}” was started in the meantime.`);
      } else {
        setSwitchError(errorMessage(err, "Couldn't switch timers."));
        await invalidateTracking();
      }
    } finally {
      setSwitching(false);
    }
  };

  const value = useMemo(() => ({ start, stop, pendingTaskId }), [start, stop, pendingTaskId]);

  return (
    <TimerContext.Provider value={value}>
      {children}
      <ConfirmDialog
        open={conflict !== null}
        title="Switch timers?"
        description={
          conflict && (
            <>
              A timer is already running for <strong className="font-medium text-slate-900">“{conflict.running.task.title}”</strong>.
              Stop it and start <strong className="font-medium text-slate-900">“{conflict.wanted.title}”</strong>?
            </>
          )
        }
        confirmLabel="Stop and switch"
        onConfirm={() => void confirmSwitch()}
        onCancel={() => setConflict(null)}
        pending={switching}
        error={switchError}
      />
    </TimerContext.Provider>
  );
}

export function useTimerActions(): TimerActions {
  const ctx = useContext(TimerContext);
  if (!ctx) throw new Error("useTimerActions must be used inside TimerProvider");
  return ctx;
}
