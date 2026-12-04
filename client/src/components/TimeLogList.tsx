import { useState, type FormEvent } from "react";
import { useDeleteTimeLog, useTimeLogs, useUpdateTimeLog } from "../api/timeLogs.ts";
import { fieldErrorsOf } from "../lib/api.ts";
import { formatDateTime, formatDuration, formatTime, fromDateTimeLocalValue, toDateTimeLocalValue } from "../lib/format.ts";
import type { TimeLog } from "../lib/types.ts";
import { LiveDuration } from "./LiveDuration.tsx";
import { Button, IconButton } from "./ui/Button.tsx";
import { ConfirmDialog } from "./ui/ConfirmDialog.tsx";
import { FormError, TextField } from "./ui/Field.tsx";
import { PencilIcon, TrashIcon } from "./ui/icons.tsx";
import { EmptyState, ErrorState, errorMessage, LoadingState } from "./ui/States.tsx";
import { useToast } from "./ui/Toast.tsx";

export function TimeLogList({ taskId }: { taskId: string }) {
  const logs = useTimeLogs(taskId);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<TimeLog | null>(null);
  const del = useDeleteTimeLog();
  const toast = useToast();

  if (logs.isPending) return <LoadingState label="Loading time entries…" />;
  if (logs.isError) return <ErrorState error={logs.error} onRetry={() => void logs.refetch()} title="Couldn't load time entries" />;
  if (logs.data.length === 0) {
    return <EmptyState title="No time tracked yet">Start the timer to log time on this task.</EmptyState>;
  }

  return (
    <>
      <ul className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white">
        {logs.data.map((log) =>
          editingId === log.id ? (
            <EditTimeLogRow key={log.id} log={log} onDone={() => setEditingId(null)} />
          ) : (
            <li key={log.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
              <div className="min-w-0 flex-1 text-sm text-slate-700">
                <span className="font-medium text-slate-900">{formatDateTime(log.startTime)}</span>
                <span className="text-slate-400"> → </span>
                {log.endTime ? <span>{formatTime(log.endTime)}</span> : <span className="font-medium text-indigo-700">running</span>}
              </div>
              <span className={`text-sm tabular-nums ${log.isRunning ? "font-semibold text-indigo-700" : "text-slate-700"}`}>
                {log.isRunning ? (
                  <LiveDuration runningSince={log.startTime} format="clock" />
                ) : (
                  formatDuration(log.durationSeconds ?? 0)
                )}
              </span>
              <div className="flex items-center">
                {log.isRunning ? (
                  <span className="text-xs text-slate-400">Stop the timer to edit</span>
                ) : (
                  <>
                    <IconButton label={`Edit entry from ${formatDateTime(log.startTime)}`} icon={<PencilIcon />} onClick={() => setEditingId(log.id)} />
                    <IconButton
                      label={`Delete entry from ${formatDateTime(log.startTime)}`}
                      icon={<TrashIcon />}
                      className="hover:text-red-600"
                      onClick={() => {
                        del.reset();
                        setDeleting(log);
                      }}
                    />
                  </>
                )}
              </div>
            </li>
          ),
        )}
      </ul>
      <ConfirmDialog
        open={deleting !== null}
        destructive
        title="Delete time entry?"
        description={
          deleting && (
            <>
              The entry from {formatDateTime(deleting.startTime)} ({formatDuration(deleting.durationSeconds ?? 0)}) will be removed from
              this task's total.
            </>
          )
        }
        confirmLabel="Delete entry"
        pending={del.isPending}
        error={del.error ? errorMessage(del.error) : undefined}
        onCancel={() => setDeleting(null)}
        onConfirm={() =>
          deleting &&
          del.mutate(deleting.id, {
            onSuccess: () => {
              toast("Time entry deleted", "success");
              setDeleting(null);
            },
          })
        }
      />
    </>
  );
}

function EditTimeLogRow({ log, onDone }: { log: TimeLog; onDone: () => void }) {
  const update = useUpdateTimeLog();
  const toast = useToast();
  const initialStart = toDateTimeLocalValue(log.startTime);
  const initialEnd = log.endTime ? toDateTimeLocalValue(log.endTime) : "";
  const [start, setStart] = useState(initialStart);
  const [end, setEnd] = useState(initialEnd);
  const [localErrors, setLocalErrors] = useState<Record<string, string[]>>({});

  const submit = (e: FormEvent) => {
    e.preventDefault();
    // Send only what changed, so untouched values keep their exact server precision.
    const body: { id: string; startTime?: string; endTime?: string } = { id: log.id };
    const errors: Record<string, string[]> = {};
    if (start !== initialStart) {
      const iso = fromDateTimeLocalValue(start);
      if (iso) body.startTime = iso;
      else errors.startTime = ["Enter a valid date and time"];
    }
    if (end !== initialEnd) {
      const iso = fromDateTimeLocalValue(end);
      if (iso) body.endTime = iso;
      else errors.endTime = ["Enter a valid date and time"];
    }
    setLocalErrors(errors);
    if (Object.keys(errors).length) return;
    if (!body.startTime && !body.endTime) return onDone();
    update.mutate(body, {
      onSuccess: () => {
        toast("Time entry updated", "success");
        onDone();
      },
    });
  };

  // Validation (end after start, not in the future, max 24h) is the server's; show its messages.
  const fields = { ...fieldErrorsOf(update.error), ...localErrors };
  return (
    <li className="bg-slate-50 px-4 py-4">
      <form onSubmit={submit} className="space-y-3" noValidate>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <TextField label="Start time" type="datetime-local" step={1} value={start} onChange={(e) => setStart(e.target.value)} errors={fields.startTime} required autoFocus />
          <TextField label="End time" type="datetime-local" step={1} value={end} onChange={(e) => setEnd(e.target.value)} errors={fields.endTime} required />
        </div>
        <FormError messages={[update.error && !Object.keys(fieldErrorsOf(update.error)).length ? errorMessage(update.error) : undefined, ...(fields._root ?? [])]} />
        <div className="flex gap-2">
          <Button type="submit" size="sm" variant="primary" loading={update.isPending}>
            Save
          </Button>
          <Button size="sm" onClick={onDone} disabled={update.isPending}>
            Cancel
          </Button>
        </div>
      </form>
    </li>
  );
}
