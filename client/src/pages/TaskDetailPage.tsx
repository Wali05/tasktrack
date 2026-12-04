import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useTask } from "../api/tasks.ts";
import { useCurrentTimer } from "../api/timer.ts";
import { LiveDuration } from "../components/LiveDuration.tsx";
import { DeleteTaskDialog, EditTaskDialog } from "../components/TaskDialogs.tsx";
import { TimeLogList } from "../components/TimeLogList.tsx";
import { TimerButton } from "../components/TimerButton.tsx";
import { Button, focusRing } from "../components/ui/Button.tsx";
import { ArrowLeftIcon, PencilIcon, TrashIcon } from "../components/ui/icons.tsx";
import { EmptyState, ErrorState, LoadingState } from "../components/ui/States.tsx";
import { StatusBadge } from "../components/ui/StatusBadge.tsx";
import { ApiError } from "../lib/api.ts";
import { formatDateTime } from "../lib/format.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function TaskDetailPage() {
  const { id = "" } = useParams();
  if (!UUID.test(id)) return <TaskNotFound />;
  return <TaskDetail id={id} />;
}

function BackLink() {
  return (
    <Link to="/" className={`inline-flex items-center gap-1.5 rounded text-sm text-slate-500 hover:text-slate-900 ${focusRing}`}>
      <ArrowLeftIcon /> All tasks
    </Link>
  );
}

function TaskNotFound() {
  return (
    <div className="space-y-6">
      <BackLink />
      <EmptyState title="Task not found">It may have been deleted.</EmptyState>
    </div>
  );
}

function TaskDetail({ id }: { id: string }) {
  const task = useTask(id);
  const { data: running } = useCurrentTimer();
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);

  if (task.isPending) return <LoadingState label="Loading task…" />;
  if (task.isError) {
    if (task.error instanceof ApiError && task.error.status === 404) return <TaskNotFound />;
    return (
      <div className="space-y-6">
        <BackLink />
        <ErrorState error={task.error} onRetry={() => void task.refetch()} title="Couldn't load this task" />
      </div>
    );
  }

  const t = task.data;
  const isRunning = running?.taskId === t.id;

  return (
    <div className="space-y-8">
      <BackLink />

      <section aria-labelledby="task-title" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <StatusBadge status={t.status} />
            <h1 id="task-title" className="mt-2 text-xl font-semibold break-words text-slate-900">
              {t.title}
            </h1>
            <p className="mt-1 text-xs text-slate-500">
              Created {formatDateTime(t.createdAt)}
              {t.completedAt && <> · Completed {formatDateTime(t.completedAt)}</>}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" icon={<PencilIcon />} onClick={() => setEditing(true)}>
              Edit
            </Button>
            <Button size="sm" icon={<TrashIcon />} onClick={() => setDeleting(true)} className="hover:text-red-600">
              Delete
            </Button>
          </div>
        </div>

        {t.description ? (
          <p className="mt-4 text-sm break-words whitespace-pre-line text-slate-700">{t.description}</p>
        ) : (
          <p className="mt-4 text-sm text-slate-400 italic">No description</p>
        )}

        <details className="mt-4 text-sm">
          <summary className={`cursor-pointer rounded text-slate-500 hover:text-slate-700 ${focusRing}`}>Original input</summary>
          <p className="mt-2 rounded-lg bg-slate-50 px-3 py-2 break-words whitespace-pre-line text-slate-600">{t.naturalLanguageInput}</p>
        </details>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-xl bg-slate-50 px-4 py-3">
          <div>
            <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">Total tracked</p>
            <LiveDuration
              baseSeconds={t.stoppedSeconds}
              runningSince={isRunning ? running?.startTime : null}
              format="clock"
              className={`font-mono text-2xl font-semibold ${isRunning ? "text-indigo-700" : "text-slate-900"}`}
            />
          </div>
          <TimerButton task={t} size="md" />
        </div>
      </section>

      <section aria-labelledby="time-logs-heading" className="space-y-3">
        <h2 id="time-logs-heading" className="text-sm font-semibold text-slate-900">
          Time entries
        </h2>
        <TimeLogList taskId={t.id} />
      </section>

      <EditTaskDialog task={t} open={editing} onClose={() => setEditing(false)} />
      <DeleteTaskDialog task={t} open={deleting} onClose={() => setDeleting(false)} onDeleted={() => navigate("/", { replace: true })} />
    </div>
  );
}
