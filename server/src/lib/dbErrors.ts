import { Prisma } from "../generated/prisma/client.js";

/*
 * Prisma exposes PostgreSQL's SQLSTATE in driver adapter errors, including exclusion
 * violations that share a Prisma code with other database errors.
 */

interface AdapterCause {
  originalCode?: string;
  code?: string;
}

function sqlState(err: unknown): string | undefined {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError)) return undefined;
  const meta = err.meta as { driverAdapterError?: { cause?: AdapterCause } } | undefined;
  const cause = meta?.driverAdapterError?.cause;
  return cause?.originalCode ?? cause?.code;
}

/** Unique violation (SQLSTATE 23505 / Prisma P2002). */
export function isUniqueViolation(err: unknown): boolean {
  return (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") || sqlState(err) === "23505";
}

/** Exclusion-constraint violation (SQLSTATE 23P01). */
export function isExclusionViolation(err: unknown): boolean {
  return sqlState(err) === "23P01";
}

/** Transaction write conflict or deadlock (Prisma P2034). */
export function isTransactionWriteConflict(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2034";
}
