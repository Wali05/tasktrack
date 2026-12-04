import { useSyncExternalStore } from "react";

/*
 * A single shared 1-second clock. Components that show live durations read `now` and
 * compute elapsed time from a server timestamp; nothing accumulates ticks, so values stay
 * correct across background tabs, sleep and refresh. The interval only runs while at
 * least one component is subscribed, and it re-reads the clock as soon as the tab
 * becomes visible again (browsers throttle timers in background tabs).
 */

let now = Date.now();
const listeners = new Set<() => void>();
let interval: number | undefined;

function tick() {
  now = Date.now();
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) {
    tick();
    interval = window.setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", tick);
    }
  };
}

export function useNow(): number {
  return useSyncExternalStore(subscribe, () => now);
}
