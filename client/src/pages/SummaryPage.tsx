import type { ReactNode } from "react";
import { Link } from "react-router";
import { useDailySummary, useWeeklySummary } from "../api/summary.ts";
import { LiveDuration } from "../components/LiveDuration.tsx";
import { WeeklyChart } from "../components/WeeklyChart.tsx";
import { focusRing } from "../components/ui/Button.tsx";
import { EmptyState, ErrorState, LoadingState } from "../components/ui/States.tsx";
import { StatusBadge } from "../components/ui/StatusBadge.tsx";
import { browserTimeZone, formatCalendarDate, formatDuration, formatTime, timeZoneLabel } from "../lib/format.ts";

function Card({ title, children, className = "" }: { title: string; children: ReactNode; className?: string }) {
  const id = `card-${title.replace(/\W+/g, "-").toLowerCase()}`;
  return (
    <section aria-labelledby={id} className={`rounded-2xl border border-slate-200 bg-white p-5 shadow-sm ${className}`}>
      <h2 id={id} className="text-sm font-semibold text-slate-900">
        {title}
      </h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <dt className="text-xs font-medium tracking-wide text-slate-500 uppercase">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold text-slate-900 tabular-nums">{children}</dd>
    </div>
  );
}

const taskLink = `rounded text-sm font-medium text-slate-800 hover:text-indigo-700 hover:underline ${focusRing}`;

export function SummaryPage() {
  const timezone = browserTimeZone();
  const daily = useDailySummary(timezone);
  const weekly = useWeeklySummary(timezone);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Today</h1>
        <p className="mt-1 text-sm text-slate-500">
          {daily.data ? formatCalendarDate(daily.data.date) : "\u00a0"} ·{" "}
          <span title={timezone}>{timeZoneLabel(timezone)}</span>
        </p>
      </div>

      {daily.isPending ? (
        <LoadingState label="Loading today's summary…" />
      ) : daily.isError ? (
        <ErrorState error={daily.error} onRetry={() => void daily.refetch()} title="Couldn't load today's summary" />
      ) : (
        (() => {
          const s = daily.data;
          const running = s.tasksWorkedOn.some((t) => t.isRunning);
          const maxSeconds = Math.max(...s.tasksWorkedOn.map((t) => t.seconds), 1);
          return (
            <>
              <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Stat label="Tracked today">
                  {/* A running timer keeps adding to today's total, anchored to when this data arrived. */}
                  <LiveDuration baseSeconds={s.totalSeconds} runningSinceMs={running ? s.receivedAt : null} />
                </Stat>
                <Stat label="Worked on">{s.tasksWorkedOn.length}</Stat>
                <Stat label="Completed">{s.tasksCompleted.length}</Stat>
                <Stat label="Still open">{s.openTasks.length}</Stat>
              </dl>

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <Card title="Time per task" className="lg:col-span-2">
                  {s.tasksWorkedOn.length === 0 ? (
                    <EmptyState title="No time tracked today yet">Start a timer on a task and it will show up here.</EmptyState>
                  ) : (
                    <ul className="space-y-3">
                      {s.tasksWorkedOn.map((t) => (
                        <li key={t.id}>
                          <div className="flex items-baseline justify-between gap-3">
                            <Link to={`/tasks/${t.id}`} className={`min-w-0 truncate ${taskLink}`}>
                              {t.title}
                            </Link>
                            <span className={`shrink-0 text-sm tabular-nums ${t.isRunning ? "font-semibold text-indigo-700" : "text-slate-600"}`}>
                              <LiveDuration baseSeconds={t.seconds} runningSinceMs={t.isRunning ? s.receivedAt : null} />
                            </span>
                          </div>
                          <div className="mt-1.5 h-1.5 rounded-full bg-slate-100" aria-hidden="true">
                            <div className={`h-full rounded-full ${t.isRunning ? "bg-indigo-600" : "bg-indigo-400"}`} style={{ width: `${(t.seconds / maxSeconds) * 100}%` }} />
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>

                <Card title="Completed today">
                  {s.tasksCompleted.length === 0 ? (
                    <p className="text-sm text-slate-500">Nothing completed yet today.</p>
                  ) : (
                    <ul className="space-y-2">
                      {s.tasksCompleted.map((t) => (
                        <li key={t.id} className="flex items-baseline justify-between gap-3">
                          <Link to={`/tasks/${t.id}`} className={`min-w-0 truncate ${taskLink}`}>
                            {t.title}
                          </Link>
                          <span className="shrink-0 text-xs text-slate-500">{formatTime(t.completedAt)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>

                <Card title="Still open">
                  {s.openTasks.length === 0 ? (
                    <p className="text-sm text-slate-500">No open tasks. Nice work.</p>
                  ) : (
                    <ul className="space-y-2">
                      {s.openTasks.map((t) => (
                        <li key={t.id} className="flex items-center justify-between gap-3">
                          <Link to={`/tasks/${t.id}`} className={`min-w-0 truncate ${taskLink}`}>
                            {t.title}
                          </Link>
                          <StatusBadge status={t.status} />
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              </div>
            </>
          );
        })()
      )}

      <Card title="Last 7 days">
        {weekly.isPending ? (
          <LoadingState label="Loading the last seven days…" />
        ) : weekly.isError ? (
          <ErrorState error={weekly.error} onRetry={() => void weekly.refetch()} title="Couldn't load the weekly chart" />
        ) : weekly.data.totalSeconds === 0 ? (
          <EmptyState title="No time tracked in the last seven days" />
        ) : (
          <>
            <p className="-mt-2 mb-4 text-sm text-slate-500">{formatDuration(weekly.data.totalSeconds)} in total</p>
            <WeeklyChart weekly={weekly.data} />
          </>
        )}
      </Card>
    </div>
  );
}
