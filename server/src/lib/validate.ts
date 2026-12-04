import type { Request } from "express";
import { z } from "zod";
import { createFieldErrors, ValidationError, type FieldErrors } from "./errors.js";

function toFieldErrors(error: z.ZodError): FieldErrors {
  const fields = createFieldErrors();
  const add = (key: string, message: string) => (fields[key] ??= []).push(message);
  for (const issue of error.issues) {
    const prefix = issue.path.join(".");
    if (issue.code === "unrecognized_keys") {
      // Report each unknown field under its own name rather than one root-level error.
      for (const key of issue.keys) add(prefix ? `${prefix}.${key}` : key, "Unknown field");
      continue;
    }
    add(prefix || "_root", issue.message);
  }
  return fields;
}

function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (!result.success) throw new ValidationError(toFieldErrors(result.error));
  return result.data;
}

/** Validates req.body, throwing a 400 ValidationError with field-level details. */
export function parseBody<S extends z.ZodType>(schema: S, req: Request): z.output<S> {
  // express.json() leaves body undefined when there's no JSON payload; validate as {} so
  // missing fields are reported individually instead of as one root-level error.
  return parse(schema, req.body ?? {});
}

export function parseParams<S extends z.ZodType>(schema: S, req: Request): z.output<S> {
  return parse(schema, req.params);
}

export function parseQuery<S extends z.ZodType>(schema: S, req: Request): z.output<S> {
  return parse(schema, req.query);
}

/** Route params of the form /:id where id must be a UUID. */
export const idParamsSchema = z.strictObject({ id: z.uuid("Must be a valid UUID") });

/** For endpoints that take no body: rejects any field (e.g. client-supplied timestamps). */
export const emptyBodySchema = z.strictObject({});
