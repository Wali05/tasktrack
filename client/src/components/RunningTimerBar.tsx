import { Link } from "react-router";
import { useCurrentTimer } from "../api/timer.ts";
import { useTimerActions } from "../timer/TimerContext.tsx";
import { LiveDuration } from "./LiveDuration.tsx";
import { Button, focusRing } from "./ui/Button.tsx";
import { StopIcon } from "./ui/icons.tsx";

/** Persistent strip showing the running timer on every page (restored from the server on load). */
export function RunningTimerBar() {
  const { data: running } = useCurrentTimer();
  const { stop, pendingTaskId } = useTimerActions();
  if (!running) return null;

  return (
    <div className="border-b border-indigo-200 bg-indigo-50">
      <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-2 sm:px-6">
        <span className="relative flex h-2.5 w-2.5 shrink-0" aria-hidden="true">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-indigo-400 opacity-60 motion-reduce:hidden" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-indigo-600" />
        </span>
        <p className="min-w-0 flex-1 truncate text-sm text-indigo-950">
          <span className="sr-only">Timer running for </span>
          <Link to={`/tasks/${running.taskId}`} className={`rounded font-medium hover:underline ${focusRing}`}>
            {running.task.title}
          </Link>
        </p>
        <LiveDuration runningSince={running.startTime} format="clock" className="font-mono text-sm font-semibold text-indigo-950" />
        <Button
          size="sm"
          variant="secondary"
          icon={<StopIcon />}
          loading={pendingTaskId === running.taskId}
          onClick={() => void stop({ id: running.taskId, title: running.task.title })}
          aria-label={`Stop timer for ${running.task.title}`}
        >
          Stop
        </Button>
      </div>
    </div>
  );
}
