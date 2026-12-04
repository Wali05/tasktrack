import { useSearchParams } from "react-router";
import { useTasks } from "../api/tasks.ts";
import { CreateTaskPanel } from "../components/CreateTaskPanel.tsx";
import { TaskCard } from "../components/TaskCard.tsx";
import { focusRing } from "../components/ui/Button.tsx";
import { ClockIcon } from "../components/ui/icons.tsx";
import { EmptyState, ErrorState, SkeletonList } from "../components/ui/States.tsx";
import { STATUS_LABEL, TASK_STATUSES, type TaskStatus } from "../lib/types.ts";

type Filter = TaskStatus | "ALL";
const FILTERS: Filter[] = ["ALL", ...TASK_STATUSES];
const filterLabel = (f: Filter) => (f === "ALL" ? "All" : STATUS_LABEL[f]);

export function TasksPage() {
  const [params, setParams] = useSearchParams();
  const raw = params.get("status");
  const filter: Filter = raw && (TASK_STATUSES as readonly string[]).includes(raw) ? (raw as TaskStatus) : "ALL";
  const tasks = useTasks(filter);

  const setFilter = (f: Filter) => setParams(f === "ALL" ? {} : { status: f }, { replace: true });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Tasks</h1>
        <p className="mt-1 text-sm text-slate-500">Describe what you need to do, then track time against it.</p>
      </div>

      <CreateTaskPanel />

      <section aria-labelledby="task-list-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="task-list-heading" className="text-sm font-semibold text-slate-900">
            {filter === "ALL" ? "All tasks" : `${filterLabel(filter)} tasks`}
            {tasks.data && <span className="ml-2 font-normal text-slate-500">{tasks.data.length}</span>}
          </h2>
          <div role="group" aria-label="Filter by status" className="flex rounded-lg bg-slate-200/60 p-0.5">
            {FILTERS.map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={filter === f}
                onClick={() => setFilter(f)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors sm:px-3 sm:text-sm ${focusRing} ${
                  filter === f ? "bg-white text-slate-900 shadow-xs" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {filterLabel(f)}
              </button>
            ))}
          </div>
        </div>

        {tasks.isPending ? (
          <SkeletonList label="Loading tasks" />
        ) : tasks.isError ? (
          <ErrorState error={tasks.error} onRetry={() => void tasks.refetch()} title="Couldn't load your tasks" />
        ) : tasks.data.length === 0 ? (
          filter === "ALL" ? (
            <EmptyState title="No tasks yet" icon={<ClockIcon />}>
              Describe your first task above, for example “Prepare slides for Monday's review”.
            </EmptyState>
          ) : (
            <EmptyState title={`No ${filterLabel(filter).toLowerCase()} tasks`}>
              <button type="button" onClick={() => setFilter("ALL")} className={`rounded font-medium text-indigo-600 hover:text-indigo-500 ${focusRing}`}>
                Show all tasks
              </button>
            </EmptyState>
          )
        ) : (
          <ul className="space-y-3" aria-busy={tasks.isFetching || undefined}>
            {tasks.data.map((task) => (
              <TaskCard key={task.id} task={task} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
