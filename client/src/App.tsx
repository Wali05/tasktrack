import { useEffect, useState } from "react";
import { api, ApiError, type HealthResponse } from "./lib/api.ts";

type HealthState =
  | { kind: "loading" }
  | { kind: "ok"; data: HealthResponse }
  | { kind: "error"; message: string };

export default function App() {
  const [health, setHealth] = useState<HealthState>({ kind: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    api
      .get<HealthResponse>("/health", controller.signal)
      .then((data) => setHealth({ kind: "ok", data }))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setHealth({ kind: "error", message: err instanceof ApiError ? err.message : "Unexpected error" });
      });
    return () => controller.abort();
  }, []);

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
      <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-semibold text-slate-900">TaskTrack</h1>
        <div className="mt-4 flex items-center gap-2 text-sm">
          <span
            className={
              "inline-block h-2.5 w-2.5 rounded-full " +
              (health.kind === "ok" ? "bg-emerald-500" : health.kind === "error" ? "bg-red-500" : "bg-slate-300")
            }
          />
          {health.kind === "loading" && <span className="text-slate-500">Checking API…</span>}
          {health.kind === "ok" && (
            <span className="text-slate-700">
              API is up · database {health.data.database}
            </span>
          )}
          {health.kind === "error" && <span className="text-red-600">API unavailable: {health.message}</span>}
        </div>
      </div>
    </main>
  );
}
