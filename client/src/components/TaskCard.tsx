import { useState } from "react";
import { Link } from "react-router";
import { useCurrentTimer } from "../api/timer.ts";
import { useUpdateTask } from "../api/tasks.ts";
import { STATUS_LABEL, TASK_STATUSES, type Task, type TaskStatus } from "../lib/types.ts";
import { LiveDuration } from "./LiveDuration.tsx";
import { DeleteTaskDialog, EditTaskDialog } from "./TaskDialogs.tsx";
import { TimerButton } from "./TimerButton.tsx";
import { focusRing, IconButton } from "./ui/Button.tsx";
import { ClockIcon, PencilIcon, TrashIcon } from "./ui/icons.tsx";
import { errorMessage } from "./ui/States.tsx";
import { StatusBadge } from "./ui/StatusBadge.tsx";
import { useToast } from "./ui/Toast.tsx";

export function TaskCard({ task }: { task: Task }) {
  const { data: running } = useCurrentTimer();
  const update = useUpdateTask();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const isRunning = running?.taskId === task.id;

  const changeStatus = (status: TaskStatus) =>
    update.mutate(
      { id: task.id, status },
      { onError: (err) => toast(errorMessage(err, "Couldn't change the status."), "error") },
    );

  return (
    <li
      className={`rounded-xl border bg-white p-4 shadow-xs transition-colors ${
        isRunning ? "border-indigo-300 ring-1 ring-indigo-200" : "border-slate-200"
      }`}
    >
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="min-w-0 text-sm font-semibold text-slate-900">
              <Link to={`/tasks/${task.id}`} className={`rounded break-words hover:text-indigo-700 hover:underline ${focusRing}`}>
                {task.title}
              </Link>
            </h3>
            <StatusBadge status={task.status} />
          </div>
          {task.description && (
            // Plain text only: React escapes it, and line breaks are preserved with CSS.
            <p className="mt-1 line-clamp-2 text-sm break-words whitespace-pre-line text-slate-600">{task.description}</p>
          )}
        </div>
        <div className="flex shrink-0 items-center">
          <IconButton label={`Edit ${task.title}`} icon={<PencilIcon />} onClick={() => setEditing(true)} />
          <IconButton label={`Delete ${task.title}`} icon={<TrashIcon />} onClick={() => setDeleting(true)} className="hover:text-red-600" />
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className={`inline-flex items-center gap-1.5 text-sm ${isRunning ? "font-medium text-indigo-700" : "text-slate-600"}`}>
          <ClockIcon className="shrink-0" />
          <span className="sr-only">Tracked time: </span>
          <LiveDuration baseSeconds={task.stoppedSeconds} runningSince={isRunning ? running?.startTime : null} />
        </span>
        <label className="sr-only" htmlFor={`status-${task.id}`}>
          Status of {task.title}
        </label>
        <select
          id={`status-${task.id}`}
          value={task.status}
          disabled={update.isPending}
          onChange={(e) => changeStatus(e.target.value as TaskStatus)}
          className={`h-8 rounded-lg border-0 bg-white py-0 pr-8 pl-2.5 text-sm text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 ${focusRing}`}
        >
          {TASK_STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABEL[s]}
            </option>
          ))}
        </select>
        <div className="ml-auto">
          <TimerButton task={task} />
        </div>
      </div>

      <EditTaskDialog task={task} open={editing} onClose={() => setEditing(false)} />
      <DeleteTaskDialog task={task} open={deleting} onClose={() => setDeleting(false)} />
    </li>
  );
}
