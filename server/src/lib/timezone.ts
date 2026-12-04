/*
 * Local-day boundaries for an IANA time zone, computed with Intl (Node's ICU data knows
 * every zone and legacy alias, e.g. both "Asia/Kolkata" and "Asia/Calcutta"). Results are
 * plain UTC instants, so SQL never needs the zone name: the database's own tz data, which
 * may lack legacy aliases, is irrelevant.
 */

/**
 * Formatters keyed by canonical zone name only ("asia/kolkata", "Asia/Kolkata" and
 * "Asia/Calcutta" share one entry), so client-supplied spellings can't grow the cache.
 * It is also capped; the oldest entry is evicted first. ICU knows a few hundred zones.
 */
const MAX_CACHED_ZONES = 512;
const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  const hit = formatters.get(timeZone);
  if (hit) return hit;
  // Throws RangeError for unknown zones.
  const created = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  const canonical = created.resolvedOptions().timeZone;
  const existing = formatters.get(canonical);
  if (existing) return existing;
  if (formatters.size >= MAX_CACHED_ZONES) {
    const oldest = formatters.keys().next().value;
    if (oldest !== undefined) formatters.delete(oldest);
  }
  formatters.set(canonical, created);
  return created;
}

/** For tests: number of cached formatters. */
export function cachedTimeZoneCount(): number {
  return formatters.size;
}

/** True if the runtime recognises the zone. */
export function isKnownTimeZone(timeZone: string): boolean {
  try {
    formatter(timeZone);
    return true;
  } catch {
    return false;
  }
}

export interface CalendarDate {
  year: number;
  month: number; // 1-12
  day: number;
}

/** The calendar date at `instant` as seen in `timeZone`. */
export function localDateAt(timeZone: string, instant: Date): CalendarDate {
  const parts = formatter(timeZone).formatToParts(instant);
  const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value);
  return { year: get("year"), month: get("month"), day: get("day") };
}

const ordinal = (d: CalendarDate) => d.year * 10_000 + d.month * 100 + d.day;

/** Adds whole calendar days (handles month/year rollover). */
export function addDays(date: CalendarDate, days: number): CalendarDate {
  const t = new Date(Date.UTC(date.year, date.month - 1, date.day + days));
  return { year: t.getUTCFullYear(), month: t.getUTCMonth() + 1, day: t.getUTCDate() };
}

export function formatDate(d: CalendarDate): string {
  return `${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`;
}

const HOUR = 3_600_000;

/**
 * The first instant whose local date in `timeZone` is `date`, i.e. local midnight, or
 * the first moment after it when a DST jump skips midnight. Binary search to the second
 * over a window covering every real UTC offset (-12h to +14h).
 */
export function startOfLocalDay(timeZone: string, date: CalendarDate): Date {
  const target = ordinal(date);
  const utcMidnight = Date.UTC(date.year, date.month - 1, date.day);
  let lo = utcMidnight - 15 * HOUR; // local date here is always before `date`
  let hi = utcMidnight + 13 * HOUR; // local date here is always `date` or later
  while (hi - lo > 1000) {
    const mid = lo + Math.floor((hi - lo) / 2000) * 1000;
    if (ordinal(localDateAt(timeZone, new Date(mid))) >= target) hi = mid;
    else lo = mid;
  }
  return new Date(hi);
}

export interface LocalDayRange {
  date: string; // YYYY-MM-DD in the zone
  start: Date; // inclusive
  end: Date; // exclusive (next local midnight); 23h or 25h long on DST change days
}

/** The local day `daysAgo` days before the one containing `now`. */
export function localDayRange(timeZone: string, now: Date, daysAgo = 0): LocalDayRange {
  const day = addDays(localDateAt(timeZone, now), -daysAgo);
  return {
    date: formatDate(day),
    start: startOfLocalDay(timeZone, day),
    end: startOfLocalDay(timeZone, addDays(day, 1)),
  };
}
