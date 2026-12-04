import { useCurrentTimer } from "../api/timer.ts";
import type { Task } from "../lib/types.ts";
import { useTimerActions } from "../timer/TimerContext.tsx";
import { Button } from "./ui/Button.tsx";
import { PlayIcon, StopIcon } from "./ui/icons.tsx";

/** Start/Stop for one task. Running state comes from the current-timer query (the source of truth). */
export function TimerButton({ task, size = "sm" }: { task: Pick<Task, "id" | "title" | "status">; size?: "sm" | "md" }) {
  const { data: running } = useCurrentTimer();
  const { start, stop, pendingTaskId } = useTimerActions();
  const isRunning = running?.taskId === task.id;
  const pending = pendingTaskId === task.id;

  if (isRunning) {
    return (
      <Button size={size} variant="danger" icon={<StopIcon />} loading={pending} onClick={() => void stop(task)} aria-label={`Stop timer for ${task.title}`}>
        Stop
      </Button>
    );
  }
  const completed = task.status === "COMPLETED";
  return (
    <Button
      size={size}
      variant="success"
      icon={<PlayIcon />}
      loading={pending}
      disabled={completed}
      title={completed ? "Reopen the task to track time" : undefined}
      onClick={() => void start(task)}
      aria-label={`Start timer for ${task.title}`}
    >
      Start
    </Button>
  );
}
