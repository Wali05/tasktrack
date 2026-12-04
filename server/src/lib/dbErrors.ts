import { Prisma } from "../generated/prisma/client.js";

/*
 * Recognising specific Postgres constraint failures. Prisma's own codes for these vary
 * (P2002 for unique; exclusion violations arrive as P2039 via the driver adapter), so
 * the Postgres SQLSTATE and constraint name carried in the adapter error are checked too.
 */

interface AdapterCause {
  originalCode?: string;
  code?: string;
  message?: string;
  originalMessage?: string;
}

function adapterCause(err: Prisma.PrismaClientKnownRequestError): AdapterCause | undefined {
  const meta = err.meta as { driverAdapterError?: { cause?: AdapterCause } } | undefined;
  return meta?.driverAdapterError?.cause;
}

function sqlState(err: unknown): string | undefined {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError)) return undefined;
  const cause = adapterCause(err);
  return cause?.originalCode ?? cause?.code;
}

function mentionsConstraint(err: unknown, constraint: string): boolean {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError)) return false;
  const cause = adapterCause(err);
  return [cause?.originalMessage, cause?.message, err.message].some((m) => m?.includes(`"${constraint}"`));
}

/** Unique violation (SQLSTATE 23505 / Prisma P2002). */
export function isUniqueViolation(err: unknown): boolean {
  return (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") || sqlState(err) === "23505";
}

/** Exclusion-constraint violation (SQLSTATE 23P01), optionally for a specific constraint. */
export function isExclusionViolation(err: unknown, constraint?: string): boolean {
  return sqlState(err) === "23P01" && (constraint === undefined || mentionsConstraint(err, constraint));
}

export const TIME_LOG_OVERLAP_CONSTRAINT = "time_logs_no_overlap";
