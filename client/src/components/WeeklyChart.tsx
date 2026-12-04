import { describeDuration, formatCalendarDate, formatDuration } from "../lib/format.ts";
import type { WeeklySummary } from "../lib/types.ts";

/** Seven bars from plain divs; each bar's value is also available as text for screen readers. */
export function WeeklyChart({ weekly }: { weekly: WeeklySummary }) {
  const max = Math.max(...weekly.days.map((d) => d.seconds), 0);
  const today = weekly.days.at(-1)?.date;

  return (
    <figure>
      <figcaption className="sr-only">
        Time tracked per day over the last seven days, {describeDuration(weekly.totalSeconds)} in total.
      </figcaption>
      <ul className="flex h-48 items-end gap-2 sm:gap-3" role="list">
        {weekly.days.map((day) => {
          const pct = max > 0 ? (day.seconds / max) * 100 : 0;
          const isToday = day.date === today;
          const weekday = formatCalendarDate(day.date, { weekday: "short" });
          const full = formatCalendarDate(day.date, { weekday: "long", day: "numeric", month: "long" });
          return (
            <li key={day.date} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
              <span className="sr-only">
                {full}: {day.seconds ? describeDuration(day.seconds) : "no time tracked"}
              </span>
              <span aria-hidden="true" className="text-[11px] whitespace-nowrap text-slate-500 tabular-nums">
                {day.seconds ? formatDuration(day.seconds).replace(/ \d+s$/, "") : ""}
              </span>
              <div aria-hidden="true" className="flex w-full max-w-12 flex-1 items-end rounded-md bg-slate-100">
                <div
                  className={`w-full rounded-md transition-[height] duration-500 ${isToday ? "bg-indigo-600" : "bg-indigo-300"}`}
                  style={{ height: `${day.seconds ? Math.max(pct, 3) : 0}%` }}
                />
              </div>
              <span aria-hidden="true" className={`text-xs ${isToday ? "font-semibold text-slate-900" : "text-slate-500"}`}>
                {isToday ? "Today" : weekday}
              </span>
            </li>
          );
        })}
      </ul>
    </figure>
  );
}
