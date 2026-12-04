import { STATUS_LABEL, type TaskStatus } from "../../lib/types.ts";

const styles: Record<TaskStatus, string> = {
  PENDING: "bg-amber-50 text-amber-800 ring-amber-600/20",
  IN_PROGRESS: "bg-sky-50 text-sky-800 ring-sky-600/20",
  COMPLETED: "bg-emerald-50 text-emerald-800 ring-emerald-600/20",
};

export function StatusBadge({ status }: { status: TaskStatus }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${styles[status]}`}>
      {STATUS_LABEL[status]}
    </span>
  );
}
