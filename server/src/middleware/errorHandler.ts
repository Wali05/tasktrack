import type { ErrorRequestHandler, RequestHandler } from "express";
import { AppError, NotFoundError, type FieldErrors } from "../lib/errors.js";

/**
 * Every error response has the shape:
 *   { "error": { "code": string, "message": string,
 *                "fields"?: { [field]: string[] }, "details"?: object } }
 */
export interface ErrorBody {
  error: { code: string; message: string; fields?: FieldErrors; details?: Record<string, unknown> };
}

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new NotFoundError(`Route ${req.method} ${req.originalUrl} not found`));
};

/** Errors raised by body-parser carry an HTTP status and a `type`. */
function isBodyParserError(err: unknown): err is { status: number; type: string } {
  return (
    typeof err === "object" &&
    err !== null &&
    "type" in err &&
    typeof err.type === "string" &&
    "status" in err &&
    typeof err.status === "number"
  );
}

export const errorHandler: ErrorRequestHandler = (err: unknown, _req, res, _next) => {
  let status = 500;
  let body: ErrorBody = { error: { code: "INTERNAL_ERROR", message: "Something went wrong" } };

  if (err instanceof AppError) {
    status = err.status;
    body = {
      error: {
        code: err.code,
        message: err.message,
        ...(err.fields && { fields: err.fields }),
        ...(err.details && { details: err.details }),
      },
    };
  } else if (isBodyParserError(err) && err.status < 500) {
    status = err.status;
    body =
      err.type === "entity.parse.failed"
        ? { error: { code: "INVALID_JSON", message: "Request body is not valid JSON" } }
        : err.type === "entity.too.large"
          ? { error: { code: "PAYLOAD_TOO_LARGE", message: "Request body is too large" } }
          : { error: { code: "BAD_REQUEST", message: "Malformed request" } };
  }

  if (status >= 500) console.error(err);
  if (res.headersSent) return;
  res.status(status).json(body);
};
