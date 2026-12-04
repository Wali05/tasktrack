import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router";
import { useMe } from "../api/auth.ts";
import { ErrorState, LoadingState } from "./ui/States.tsx";

function FullPage({ children }: { children: ReactNode }) {
  return <div className="flex min-h-dvh items-center justify-center bg-slate-50 p-6">{children}</div>;
}

/** Renders children for signed-in users; redirects to /login (remembering where they were) otherwise. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const me = useMe();
  const location = useLocation();
  if (me.isPending) return <FullPage><LoadingState /></FullPage>;
  if (me.isError) {
    return (
      <FullPage>
        <div className="w-full max-w-md"><ErrorState error={me.error} onRetry={() => void me.refetch()} title="Couldn't check your session" /></div>
      </FullPage>
    );
  }
  if (!me.data) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return children;
}

/** Login/signup: signed-in users go straight to the app. */
export function PublicOnly({ children }: { children: ReactNode }) {
  const me = useMe();
  const location = useLocation();
  if (me.isPending) return <FullPage><LoadingState /></FullPage>;
  if (me.data) {
    const from = (location.state as { from?: string } | null)?.from;
    return <Navigate to={from && from.startsWith("/") ? from : "/"} replace />;
  }
  return children;
}
