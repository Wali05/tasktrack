import { useEffect, useRef, useState, type FormEvent } from "react";
import { useDeleteTask, useUpdateTask, type UpdateTaskInput } from "../api/tasks.ts";
import { fieldErrorsOf } from "../lib/api.ts";
import { formatDuration } from "../lib/format.ts";
import { STATUS_LABEL, TASK_STATUSES, type Task, type TaskStatus } from "../lib/types.ts";
import { Button } from "./ui/Button.tsx";
import { ConfirmDialog } from "./ui/ConfirmDialog.tsx";
import { Dialog } from "./ui/Dialog.tsx";
import { FormError, SelectField, TextAreaField, TextField } from "./ui/Field.tsx";
import { errorMessage } from "./ui/States.tsx";
import { useToast } from "./ui/Toast.tsx";

export function EditTaskDialog({ task, open, onClose }: { task: Task; open: boolean; onClose: () => void }) {
  const update = useUpdateTask();
  const toast = useToast();
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description ?? "");
  const [status, setStatus] = useState<TaskStatus>(task.status);
  // The values the form opened with; only fields that differ from these are sent, so a
  // concurrent change elsewhere (e.g. completed in another tab) isn't overwritten.
  const initial = useRef({ title: task.title, description: task.description ?? "", status: task.status });

  // Re-seed the form each time the dialog opens.
  useEffect(() => {
    if (open) {
      initial.current = { title: task.title, description: task.description ?? "", status: task.status };
      setTitle(task.title);
      setDescription(task.description ?? "");
      setStatus(task.status);
      update.reset();
    }
  }, [open]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const changes: UpdateTaskInput = {};
    if (title !== initial.current.title) changes.title = title;
    if (description !== initial.current.description) changes.description = description.trim() ? description : null;
    if (status !== initial.current.status) changes.status = status;
    if (Object.keys(changes).length === 0) return onClose();
    update.mutate(
      { id: task.id, ...changes },
      {
        onSuccess: () => {
          toast("Task updated", "success");
          onClose();
        },
      },
    );
  };

  const fields = fieldErrorsOf(update.error);
  const formId = `edit-task-${task.id}`;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Edit task"
      busy={update.isPending}
      actions={
        <>
          <Button onClick={onClose} disabled={update.isPending}>
            Cancel
          </Button>
          <Button type="submit" form={formId} variant="primary" loading={update.isPending} disabled={!title.trim()}>
            Save changes
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="space-y-4" noValidate>
        <TextField label="Title" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} errors={fields.title} autoFocus />
        <TextAreaField label="Description" rows={4} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} errors={fields.description} hint="Optional" />
        <SelectField
          label="Status"
          value={status}
          onChange={(e) => setStatus(e.target.value as TaskStatus)}
          errors={fields.status}
          hint={status === "COMPLETED" && task.isRunning ? "Completing the task stops its running timer." : undefined}
        >
          {TASK_STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABEL[s]}
            </option>
          ))}
        </SelectField>
        <FormError
          messages={[update.error && !Object.keys(fields).length ? errorMessage(update.error) : undefined, ...(fields._root ?? [])]}
        />
      </form>
    </Dialog>
  );
}

export function DeleteTaskDialog({
  task,
  open,
  onClose,
  onDeleted,
}: {
  task: Task;
  open: boolean;
  onClose: () => void;
  onDeleted?: () => void;
}) {
  const del = useDeleteTask();
  const toast = useToast();
  useEffect(() => {
    if (open) del.reset();
  }, [open]);

  return (
    <ConfirmDialog
      open={open}
      destructive
      title="Delete task?"
      description={
        <>
          “{task.title}” and all of its tracked time
          {task.totalSeconds > 0 ? ` (${formatDuration(task.totalSeconds)})` : ""} will be permanently deleted.
          {task.isRunning ? " Its running timer will be discarded." : ""}
        </>
      }
      confirmLabel="Delete task"
      pending={del.isPending}
      error={del.error ? errorMessage(del.error) : undefined}
      onCancel={onClose}
      onConfirm={() =>
        del.mutate(task.id, {
          onSuccess: () => {
            toast(`Deleted “${task.title}”`, "success");
            onClose();
            onDeleted?.();
          },
        })
      }
    />
  );
}
