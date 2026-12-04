import { Link } from "react-router";
import { focusRing } from "../components/ui/Button.tsx";

export function NotFoundPage() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-slate-50 px-4 text-center">
      <p className="text-sm font-semibold text-indigo-600">404</p>
      <h1 className="mt-2 text-xl font-semibold text-slate-900">Page not found</h1>
      <Link to="/" className={`mt-6 rounded text-sm font-medium text-indigo-600 hover:text-indigo-500 ${focusRing}`}>
        Back to your tasks
      </Link>
    </div>
  );
}
