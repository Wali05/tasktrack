import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";

const control =
  "block w-full rounded-lg border-0 bg-white px-3 py-2 text-sm text-slate-900 shadow-xs ring-1 ring-inset ring-slate-300 placeholder:text-slate-400 focus:ring-2 focus:ring-inset focus:ring-indigo-600 focus:outline-none disabled:bg-slate-50 disabled:text-slate-500 aria-invalid:ring-red-400 aria-invalid:focus:ring-red-500";

interface FieldShellProps {
  label: string;
  /** Visually hide the label (it stays available to screen readers). */
  hideLabel?: boolean;
  hint?: ReactNode;
  errors?: string[] | undefined;
  children: (ids: { id: string; describedBy: string | undefined; invalid: boolean }) => ReactNode;
  className?: string;
}

/** Label + control + hint + error messages, wired together with ids for assistive tech. */
export function FieldShell({ label, hideLabel, hint, errors, children, className = "" }: FieldShellProps) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = errors?.length ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;
  return (
    <div className={className}>
      <label htmlFor={id} className={hideLabel ? "sr-only" : "mb-1.5 block text-sm font-medium text-slate-700"}>
        {label}
      </label>
      {children({ id, describedBy, invalid: Boolean(errors?.length) })}
      {hint && (
        <p id={hintId} className="mt-1.5 text-xs text-slate-500">
          {hint}
        </p>
      )}
      {errors?.length ? (
        <div id={errorId} className="mt-1.5 space-y-0.5">
          {errors.map((e) => (
            <p key={e} className="text-xs font-medium text-red-600">
              {e}
            </p>
          ))}
        </div>
      ) : null}
    </div>
  );
}

type Common = { label: string; hideLabel?: boolean; hint?: ReactNode; errors?: string[] | undefined; className?: string };

export function TextField({ label, hideLabel, hint, errors, className, ...input }: Common & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <FieldShell label={label} hideLabel={hideLabel} hint={hint} errors={errors} className={className}>
      {({ id, describedBy, invalid }) => (
        <input id={id} aria-describedby={describedBy} aria-invalid={invalid || undefined} className={control} {...input} />
      )}
    </FieldShell>
  );
}

export function TextAreaField({
  label,
  hideLabel,
  hint,
  errors,
  className,
  ...textarea
}: Common & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <FieldShell label={label} hideLabel={hideLabel} hint={hint} errors={errors} className={className}>
      {({ id, describedBy, invalid }) => (
        <textarea
          id={id}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          className={`${control} resize-y`}
          {...textarea}
        />
      )}
    </FieldShell>
  );
}

export function SelectField({
  label,
  hideLabel,
  hint,
  errors,
  className,
  children,
  ...select
}: Common & SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <FieldShell label={label} hideLabel={hideLabel} hint={hint} errors={errors} className={className}>
      {({ id, describedBy, invalid }) => (
        <select id={id} aria-describedby={describedBy} aria-invalid={invalid || undefined} className={`${control} pr-8`} {...select}>
          {children}
        </select>
      )}
    </FieldShell>
  );
}

/** Non-field errors (e.g. "_root" or a generic message) shown above a form's actions. */
export function FormError({ messages }: { messages: (string | undefined)[] }) {
  const list = messages.filter((m): m is string => Boolean(m));
  if (!list.length) return null;
  return (
    <div role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-inset ring-red-200">
      {list.map((m) => (
        <p key={m}>{m}</p>
      ))}
    </div>
  );
}
