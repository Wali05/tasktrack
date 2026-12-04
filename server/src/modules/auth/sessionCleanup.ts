import { sessionRepository } from "../../repositories/session.repository.js";

const DEFAULT_INTERVAL_MS = 60 * 60 * 1000; // hourly

/**
 * Periodically deletes expired session rows. requireAuth already rejects (and deletes)
 * an expired session when it's presented, but sessions that are never presented again
 * would otherwise stay in the table forever.
 *
 * Returns a stop function for graceful shutdown.
 */
export function startSessionCleanup(intervalMs = DEFAULT_INTERVAL_MS): () => void {
  const run = async (): Promise<void> => {
    try {
      const removed = await sessionRepository.deleteExpired(new Date());
      if (removed > 0) console.log(`Session cleanup: removed ${removed} expired session(s)`);
    } catch (err) {
      console.error("Session cleanup failed", err);
    }
  };

  void run();
  const timer = setInterval(() => void run(), intervalMs);
  timer.unref(); // never keeps the process alive on its own
  return () => clearInterval(timer);
}
