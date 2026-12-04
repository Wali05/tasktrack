import { useState, type FormEvent, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { useLogin, useSignup } from "../api/auth.ts";
import { Button, focusRing } from "../components/ui/Button.tsx";
import { FormError, TextField } from "../components/ui/Field.tsx";
import { ClockIcon } from "../components/ui/icons.tsx";
import { errorMessage } from "../components/ui/States.tsx";
import { ApiError, fieldErrorsOf } from "../lib/api.ts";

function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle: string; children: ReactNode; footer: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <span className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
            <ClockIcon width={20} height={20} />
          </span>
          <h1 className="text-xl font-semibold text-slate-900">{title}</h1>
          <p className="mt-1 text-sm text-slate-500">{subtitle}</p>
        </div>
        <main className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">{children}</main>
        <p className="mt-6 text-center text-sm text-slate-600">{footer}</p>
      </div>
    </div>
  );
}

function useRedirectTarget(): string {
  const from = (useLocation().state as { from?: string } | null)?.from;
  return from && from.startsWith("/") ? from : "/";
}

export function LoginPage() {
  const login = useLogin();
  const navigate = useNavigate();
  const target = useRedirectTarget();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const fields = fieldErrorsOf(login.error);
  const generalError =
    login.error && !Object.keys(fields).length
      ? login.error instanceof ApiError && login.error.status === 401
        ? "Incorrect email or password."
        : errorMessage(login.error)
      : undefined;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    login.mutate({ email, password }, { onSuccess: () => navigate(target, { replace: true }) });
  };

  return (
    <AuthShell
      title="Sign in to TaskTrack"
      subtitle="Track your tasks and where your time goes."
      footer={
        <>
          New here?{" "}
          <Link to="/signup" state={{ from: target }} className={`rounded font-medium text-indigo-600 hover:text-indigo-500 ${focusRing}`}>
            Create an account
          </Link>
        </>
      }
    >
      <form onSubmit={submit} noValidate className="space-y-4">
        <TextField label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} errors={fields.email} autoFocus />
        <TextField label="Password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} errors={fields.password} />
        <FormError messages={[generalError, ...(fields._root ?? [])]} />
        <Button type="submit" variant="primary" className="w-full" loading={login.isPending}>
          Sign in
        </Button>
      </form>
    </AuthShell>
  );
}

export function SignupPage() {
  const signup = useSignup();
  const navigate = useNavigate();
  const target = useRedirectTarget();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const fields = fieldErrorsOf(signup.error);
  const conflict = signup.error instanceof ApiError && signup.error.status === 409;
  const generalError = signup.error && !Object.keys(fields).length && !conflict ? errorMessage(signup.error) : undefined;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    signup.mutate({ name, email, password }, { onSuccess: () => navigate(target, { replace: true }) });
  };

  return (
    <AuthShell
      title="Create your account"
      subtitle="It takes less than a minute."
      footer={
        <>
          Already have an account?{" "}
          <Link to="/login" state={{ from: target }} className={`rounded font-medium text-indigo-600 hover:text-indigo-500 ${focusRing}`}>
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={submit} noValidate className="space-y-4">
        <TextField label="Name" autoComplete="name" required value={name} onChange={(e) => setName(e.target.value)} errors={fields.name} autoFocus />
        <TextField
          label="Email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          errors={conflict ? ["An account with this email already exists. Try signing in instead."] : fields.email}
        />
        <TextField
          label="Password"
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          errors={fields.password}
          hint="At least 8 characters."
        />
        <FormError messages={[generalError, ...(fields._root ?? [])]} />
        <Button type="submit" variant="primary" className="w-full" loading={signup.isPending}>
          Create account
        </Button>
      </form>
    </AuthShell>
  );
}
