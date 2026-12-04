import { useSyncExternalStore } from "react";
import { useNow } from "../hooks/useNow.ts";

/*
 * Estimated offset between the server's clock and this device's clock, measured from
 * timer endpoint responses (which carry `serverTime`). Live elapsed time is computed as
 * (device now + offset) - server startTime, so a device whose clock is minutes off still
 * shows the right duration.
 *
 * Each sample assumes the server stamped `serverTime` at the midpoint of the request.
 * Samples from slow round trips are less precise, so a sample is only taken if its round
 * trip is no worse than 1.5x the best seen, or the current estimate is over 5 minutes old.
 */

let offsetMs = 0;
let bestRoundTripMs = Number.POSITIVE_INFINITY;
let sampledAt = 0;
const listeners = new Set<() => void>();

const STALE_AFTER_MS = 5 * 60_000;

export function recordServerTime(serverTimeIso: string, sentAt: number, receivedAt: number): void {
  const serverTime = Date.parse(serverTimeIso);
  if (Number.isNaN(serverTime) || receivedAt < sentAt) return;
  const roundTrip = receivedAt - sentAt;
  const stale = receivedAt - sampledAt > STALE_AFTER_MS;
  if (!stale && roundTrip > bestRoundTripMs * 1.5) return;

  bestRoundTripMs = stale ? roundTrip : Math.min(bestRoundTripMs, roundTrip);
  sampledAt = receivedAt;
  const next = Math.round(serverTime - (sentAt + roundTrip / 2));
  if (next !== offsetMs) {
    offsetMs = next;
    for (const listener of listeners) listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Current estimate of server time minus device time, in ms. */
export function useServerOffset(): number {
  return useSyncExternalStore(subscribe, () => offsetMs);
}

/** Server-clock "now", updated every second. */
export function useServerNow(): number {
  return useNow() + useServerOffset();
}

/** Runs a request whose response carries `serverTime` and records the clock offset. */
export async function withServerTime<T extends { serverTime: string }>(request: () => Promise<T>): Promise<T> {
  const sentAt = Date.now();
  const response = await request();
  recordServerTime(response.serverTime, sentAt, Date.now());
  return response;
}
