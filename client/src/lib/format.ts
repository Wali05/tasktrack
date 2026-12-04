const pad = (n: number) => String(n).padStart(2, "0");

/** Stopwatch style for running timers: 0:04:09, 12:30:00. */
export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(s / 3600)}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

/** Compact duration for totals: 2h 05m, 12m 30s, 45s. */
export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}h ${pad(m)}m`;
  if (m > 0) return `${m}m ${pad(s % 60)}s`;
  return `${s}s`;
}

/** Spoken form for screen readers: "2 hours 5 minutes". */
export function describeDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const parts: string[] = [];
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h) parts.push(`${h} hour${h === 1 ? "" : "s"}`);
  if (m) parts.push(`${m} minute${m === 1 ? "" : "s"}`);
  if (!h && (sec || !m)) parts.push(`${sec} second${sec === 1 ? "" : "s"}`);
  return parts.join(" ");
}

/** Whole seconds elapsed since an ISO instant, never negative (guards small clock skew). */
export function secondsSince(iso: string, now: number): number {
  return Math.max(0, Math.floor((now - new Date(iso).getTime()) / 1000));
}

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const timeOnly = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });

export const formatDateTime = (iso: string) => dateTime.format(new Date(iso));
export const formatTime = (iso: string) => timeOnly.format(new Date(iso));

/** A YYYY-MM-DD calendar date, formatted without any time-zone shift. */
export function formatCalendarDate(
  ymd: string,
  options: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long" },
): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const date = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
  return new Intl.DateTimeFormat(undefined, { ...options, timeZone: "UTC" }).format(date);
}

/** ISO instant → value for <input type="datetime-local" step="1"> in the browser's zone. */
export function toDateTimeLocalValue(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** datetime-local value (browser's zone) → ISO instant with offset, or null if invalid. */
export function fromDateTimeLocalValue(value: string): string | null {
  const d = new Date(value); // a date-time without offset is parsed as local time
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** The browser's IANA time zone (e.g. "Europe/Berlin"). */
export function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

/**
 * Human name for a zone ("India Standard Time", "Central European Time"), falling back to
 * the IANA id. Browsers may report legacy ids such as "Asia/Calcutta"; this hides that.
 */
export function timeZoneLabel(timeZone: string): string {
  for (const style of ["longGeneric", "long"] as const) {
    try {
      const part = new Intl.DateTimeFormat(undefined, { timeZone, timeZoneName: style })
        .formatToParts(new Date())
        .find((p) => p.type === "timeZoneName")?.value;
      if (part && !/^GMT[+-]?/.test(part)) return part;
    } catch {
      // unsupported style in this browser: try the next one
    }
  }
  return timeZone;
}
