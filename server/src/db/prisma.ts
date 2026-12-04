import { PrismaPg } from "@prisma/adapter-pg";
import pg from "pg";
import { PrismaClient, type Prisma } from "../generated/prisma/client.js";
import { env } from "../config/env.js";

/*
 * Every connection's session time zone is pinned to UTC. The pg driver adapter sends and
 * parses timestamps without an offset, so under a non-UTC session TimeZone (e.g. a
 * server default of Asia/Kolkata) every value written through Prisma would be shifted
 * relative to Postgres's own clock: now(), column defaults, raw SQL and expiry
 * comparisons would all disagree with Prisma by the zone offset.
 *
 * This runs as a statement on each new physical connection rather than as a startup
 * `options` parameter, because a connection URL carrying its own `options=` (some hosted
 * providers add one) silently replaces a configured options string.
 */
export const pool = new pg.Pool({
  connectionString: env.DATABASE_URL,
  // Awaited by pg-pool on every new physical connection before it is handed out. If it
  // fails, pg-pool closes that connection and the waiting query gets the error, so a
  // connection with an unknown zone can never serve queries.
  onConnect: async (client) => {
    await client.query("SET TIME ZONE 'UTC'");
  },
});

// An idle client erroring (e.g. the server restarting) must not crash the process.
pool.on("error", (err) => console.error("Idle database connection error", err));

export const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });

/** Closes Prisma and the pool it was given (Prisma doesn't end a pool it didn't create). */
export async function closeDatabase(): Promise<void> {
  await prisma.$disconnect();
  await pool.end();
}

/** Either the root client or a transaction client; repositories accept this so callers can compose them in a transaction. */
export type DbClient = Prisma.TransactionClient;

export function withTransaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T> {
  return prisma.$transaction(fn);
}
