import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { closeDatabase } from "./db/prisma.js";
import { startSessionCleanup } from "./modules/auth/sessionCleanup.js";

/** Max time to let in-flight requests finish before forcibly closing sockets. */
const SHUTDOWN_TIMEOUT_MS = 10_000;

const server = createApp().listen(env.PORT, () => {
  console.log(`API listening on http://localhost:${env.PORT} (${env.NODE_ENV})`);
});

const stopSessionCleanup = startSessionCleanup();

function closeServer(): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((err) => {
      // Already-closed is fine; anything else is a real error.
      if (err && (err as NodeJS.ErrnoException).code !== "ERR_SERVER_NOT_RUNNING") reject(err);
      else resolve();
    });
    // Stop accepting work: drop idle keep-alive sockets now; busy ones close after their response.
    server.closeIdleConnections();
  });
}

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} received, draining connections (up to ${SHUTDOWN_TIMEOUT_MS / 1000}s)`);
  stopSessionCleanup();

  // After the deadline, destroy whatever is left; that makes server.close() complete.
  const forceTimer = setTimeout(() => {
    console.warn("Shutdown timeout reached, closing remaining connections");
    server.closeAllConnections();
  }, SHUTDOWN_TIMEOUT_MS);
  forceTimer.unref();

  let exitCode = 0;
  try {
    await closeServer();
  } catch (err) {
    console.error("Error while closing HTTP server", err);
    exitCode = 1;
  } finally {
    clearTimeout(forceTimer);
  }

  // Only now is no request still using the database.
  try {
    await closeDatabase();
  } catch (err) {
    console.error("Error while closing the database", err);
    exitCode = 1;
  }

  console.log("Shutdown complete");
  process.exit(exitCode);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
