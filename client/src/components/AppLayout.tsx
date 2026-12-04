import { NavLink, Outlet, useNavigate } from "react-router";
import { useLogout, useMe } from "../api/auth.ts";
import { isUnauthorized } from "../api/queryClient.ts";
import { RunningTimerBar } from "./RunningTimerBar.tsx";
import { Button, focusRing } from "./ui/Button.tsx";
import { ClockIcon } from "./ui/icons.tsx";
import { errorMessage } from "./ui/States.tsx";
import { useToast } from "./ui/Toast.tsx";

const navClass = ({ isActive }: { isActive: boolean }) =>
  `rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${focusRing} ${
    isActive ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
  }`;

export function AppLayout() {
  const { data: me } = useMe();
  const logout = useLogout();
  const navigate = useNavigate();
  const toast = useToast();

  const signOut = () =>
    logout.mutate(undefined, {
      onSuccess: () => navigate("/login", { replace: true }),
      onError: (err) => {
        // 401: the session was already gone; the shared handler has signed us out.
        if (isUnauthorized(err)) return;
        toast(`Couldn't sign out: ${errorMessage(err)} You're still signed in.`, "error", { label: "Try again", onClick: signOut });
      },
    });

  return (
    <div className="min-h-dvh bg-slate-50">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-white focus:px-3 focus:py-2 focus:shadow">
        Skip to content
      </a>
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-2 px-4 sm:gap-4 sm:px-6">
          <NavLink to="/" aria-label="TaskTrack home" className={`mr-1 flex items-center gap-2 rounded-lg font-semibold text-slate-900 ${focusRing}`}>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600 text-white">
              <ClockIcon />
            </span>
            <span className="hidden sm:inline" aria-hidden="true">TaskTrack</span>
          </NavLink>
          <nav aria-label="Main" className="flex items-center gap-1">
            <NavLink to="/" end className={navClass}>
              Tasks
            </NavLink>
            <NavLink to="/summary" className={navClass}>
              Summary
            </NavLink>
          </nav>
          <div className="ml-auto flex items-center gap-3">
            {me && <span className="hidden max-w-48 truncate text-sm text-slate-500 md:inline">{me.name}</span>}
            <Button
              size="sm"
              variant="ghost"
              loading={logout.isPending}
              onClick={signOut}
            >
              Log out
            </Button>
          </div>
        </div>
        <RunningTimerBar />
      </header>
      <main id="main" className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8">
        <Outlet />
      </main>
    </div>
  );
}
