import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { startTimer, stopTimer } from "../api/timer.ts";
import { invalidateTracking } from "../api/queryClient.ts";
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

function runningFromConflict(err: unknown): RunningTimer | null | undefined {
  if (!(err instanceof ApiError) || err.status !== 409 || err.code !== "TIMER_ALREADY_RUNNING") return undefined;
  const running = err.details?.runningTimer;
  return running && typeof running === "object" ? (running as RunningTimer) : null;
}

/**
 * Start/stop with the server's 409 handled as a choice: if another timer is running,
 * the user is offered "Stop X and start Y" instead of an error.
 */
export function TimerProvider({ children }: { children: ReactNode }) {
  const toast = useToast();
  const [pendingTaskId, setPendingTaskId] = useState<string | null>(null);
  const [conflict, setConflict] = useState<{ wanted: TaskRef; running: RunningTimer } | null>(null);
  const [switching, setSwitching] = useState(false);
  const [switchError, setSwitchError] = useState<string>();

  const start = useCallback(
    async (task: TaskRef) => {
      setPendingTaskId(task.id);
      try {
        await startTimer(task);
      } catch (err) {
        const running = runningFromConflict(err);
        if (running === undefined) {
          toast(errorMessage(err, "Couldn't start the timer."), "error");
        } else if (running && running.taskId !== task.id) {
          setSwitchError(undefined);
          setConflict({ wanted: task, running });
        } else {
          // Already running for this task (e.g. started in another tab), or the other timer
          // stopped in the meantime: just resync with the server.
          await invalidateTracking();
        }
      } finally {
        setPendingTaskId(null);
      }
    },
    [toast],
  );

  const stop = useCallback(
    async (task: TaskRef) => {
      setPendingTaskId(task.id);
      try {
        await stopTimer(task.id);
      } catch (err) {
        if (err instanceof ApiError && err.code === "NO_RUNNING_TIMER") {
          await invalidateTracking(); // stopped elsewhere; resync
        } else {
          toast(errorMessage(err, "Couldn't stop the timer."), "error");
        }
      } finally {
        setPendingTaskId(null);
      }
    },
    [toast],
  );

  const confirmSwitch = async () => {
    if (!conflict) return;
    setSwitching(true);
    setSwitchError(undefined);
    try {
      try {
        await stopTimer(conflict.running.taskId);
      } catch (err) {
        // Already stopped elsewhere is fine; anything else aborts the switch.
        if (!(err instanceof ApiError && err.code === "NO_RUNNING_TIMER")) throw err;
      }
      await startTimer(conflict.wanted);
      setConflict(null);
    } catch (err) {
      const running = runningFromConflict(err);
      setSwitchError(
        running ? `“${running.task.title}” was started in the meantime. Try again.` : errorMessage(err, "Couldn't switch timers."),
      );
      if (running) setConflict({ wanted: conflict.wanted, running });
      await invalidateTracking();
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
