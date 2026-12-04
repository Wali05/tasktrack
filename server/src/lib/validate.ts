import type { Request } from "express";
import type { z } from "zod";
import { ValidationError, type FieldErrors } from "./errors.js";

function toFieldErrors(error: z.ZodError): FieldErrors {
  const fields: FieldErrors = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.join(".") : "_root";
    (fields[key] ??= []).push(issue.message);
  }
  return fields;
}

/** Validates req.body against a schema, throwing a 400 ValidationError with field-level details. */
export function parseBody<S extends z.ZodType>(schema: S, req: Request): z.output<S> {
  // express.json() leaves body undefined when there's no JSON payload; validate as {} so
  // missing fields are reported individually instead of as one root-level error.
  const result = schema.safeParse(req.body ?? {});
  if (!result.success) throw new ValidationError(toFieldErrors(result.error));
  return result.data;
}
