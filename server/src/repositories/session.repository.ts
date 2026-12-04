import { prisma, type DbClient } from "../db/prisma.js";
import { publicUserSelect } from "./user.repository.js";

export const sessionRepository = {
  create(data: { tokenHash: string; userId: string; expiresAt: Date }, db: DbClient = prisma) {
    return db.session.create({ data, select: { id: true, expiresAt: true } });
  },

  findByTokenHash(tokenHash: string, db: DbClient = prisma) {
    return db.session.findUnique({
      where: { tokenHash },
      select: { id: true, expiresAt: true, user: { select: publicUserSelect } },
    });
  },

  async deleteById(id: string, db: DbClient = prisma): Promise<void> {
    await db.session.deleteMany({ where: { id } });
  },

  async deleteByTokenHash(tokenHash: string, db: DbClient = prisma): Promise<void> {
    await db.session.deleteMany({ where: { tokenHash } });
  },

  /** Removes sessions that expired before `now`; returns how many were deleted. */
  async deleteExpired(now: Date, db: DbClient = prisma): Promise<number> {
    const { count } = await db.session.deleteMany({ where: { expiresAt: { lt: now } } });
    return count;
  },
};
