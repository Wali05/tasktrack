export type FieldErrors = Record<string, string[]>;

/**
 * Field-error map with no prototype. Keys come from client input (e.g. unknown field
 * names), so a plain object would resolve "toString", "constructor" or "__proto__" to
 * inherited Object.prototype members instead of absent entries.
 */
export function createFieldErrors(): FieldErrors {
  return Object.create(null) as FieldErrors;
}

export interface AppErrorOptions {
  /** Field-level validation messages, keyed by field path. */
  fields?: FieldErrors;
  /** Extra machine-readable context for the client (e.g. the conflicting running timer). */
  details?: Record<string, unknown>;
}

/** Base class for errors that map to a specific HTTP response. */
export class AppError extends Error {
  readonly fields: FieldErrors | undefined;
  readonly details: Record<string, unknown> | undefined;

  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    options: AppErrorOptions = {},
  ) {
    super(message);
    this.name = new.target.name;
    this.fields = options.fields;
    this.details = options.details;
  }
}

export class ValidationError extends AppError {
  constructor(fields: FieldErrors, message = "Request validation failed") {
    super(400, "VALIDATION_ERROR", message, { fields });
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = "Authentication required") {
    super(401, "UNAUTHORIZED", message);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "Forbidden", code = "FORBIDDEN") {
    super(403, code, message);
  }
}

/** Also used for resources owned by another user, so IDs can't be probed. */
export class NotFoundError extends AppError {
  constructor(message = "Resource not found") {
    super(404, "NOT_FOUND", message);
  }
}

export class ConflictError extends AppError {
  constructor(message: string, code = "CONFLICT", details?: Record<string, unknown>) {
    super(409, code, message, details ? { details } : {});
  }
}

export class TooManyRequestsError extends AppError {
  constructor(message = "Too many requests, please try again later") {
    super(429, "RATE_LIMITED", message);
  }
}
