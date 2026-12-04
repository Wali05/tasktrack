import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type Prisma } from "../generated/prisma/client.js";
import { env } from "../config/env.js";

// Pin the connection's session time zone to UTC. The pg driver adapter sends and
// parses timestamps without an offset, so with a non-UTC server/database TimeZone
// (e.g. Asia/Kolkata) every value written through Prisma would be shifted relative
// to Postgres's own clock: now(), column defaults, raw SQL and expiry comparisons
// would all disagree with Prisma by the zone offset.
const adapter = new PrismaPg({ connectionString: env.DATABASE_URL, options: "-c TimeZone=UTC" });

export const prisma = new PrismaClient({ adapter });

/** Either the root client or a transaction client; repositories accept this so callers can compose them in a transaction. */
export type DbClient = Prisma.TransactionClient;

export function withTransaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T> {
  return prisma.$transaction(fn);
}
