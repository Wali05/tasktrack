import { useNow } from "../hooks/useNow.ts";
import { useServerOffset } from "../lib/serverClock.ts";
import { describeDuration, formatClock, formatDuration, secondsSince } from "../lib/format.ts";

interface LiveDurationProps {
  /** Seconds already accounted for (e.g. stopped entries). */
  baseSeconds?: number;
  /** ISO start of a running timer (server clock); elapsed time since then is added live. */
  runningSince?: string | null | undefined;
  /** Client-clock anchor (ms) instead of a server timestamp, for skew-free additions. */
  runningSinceMs?: number | null | undefined;
  format?: "clock" | "compact";
  className?: string;
}

/**
 * Renders base + (now - start), recomputed from the clock every second. Only this small
 * component re-renders each tick, not the list around it.
 */
export function LiveDuration({ baseSeconds = 0, runningSince, runningSinceMs, format = "compact", className }: LiveDurationProps) {
  const ticking = Boolean(runningSince) || runningSinceMs != null;
  return ticking ? (
    <Ticking base={baseSeconds} since={runningSince ?? null} sinceMs={runningSinceMs ?? null} format={format} className={className} />
  ) : (
    <Static seconds={baseSeconds} format={format} className={className} />
  );
}

function Static({ seconds, format, className }: { seconds: number; format: "clock" | "compact"; className?: string | undefined }) {
  return (
    <span className={`tabular-nums ${className ?? ""}`} aria-label={describeDuration(seconds)}>
      {format === "clock" ? formatClock(seconds) : formatDuration(seconds)}
    </span>
  );
}

function Ticking({
  base,
  since,
  sinceMs,
  format,
  className,
}: {
  base: number;
  since: string | null;
  sinceMs: number | null;
  format: "clock" | "compact";
  className?: string | undefined;
}) {
  const deviceNow = useNow();
  const offset = useServerOffset();
  // A server timestamp is compared with server-clock now (device clock + measured offset);
  // a client-side anchor (sinceMs) is compared with the device clock.
  const elapsed = since
    ? secondsSince(since, deviceNow + offset)
    : Math.max(0, Math.floor((deviceNow - (sinceMs ?? deviceNow)) / 1000));
  const total = base + elapsed;
  // role="timer" is not announced on every change, so screen readers aren't flooded.
  return (
    <span role="timer" className={`tabular-nums ${className ?? ""}`} aria-label={describeDuration(total)}>
      {format === "clock" ? formatClock(total) : formatDuration(total)}
    </span>
  );
}
