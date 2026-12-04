import { prisma, type DbClient } from "../db/prisma.js";
import type { PublicUser } from "../types/auth.js";

/** Columns safe to return to clients — never includes passwordHash. */
export const publicUserSelect = {
  id: true,
  email: true,
  name: true,
  createdAt: true,
} as const;

export const userRepository = {
  findByEmailWithHash(email: string, db: DbClient = prisma) {
    return db.user.findUnique({
      where: { email },
      select: { ...publicUserSelect, passwordHash: true },
    });
  },

  create(data: { email: string; name: string; passwordHash: string }, db: DbClient = prisma): Promise<PublicUser> {
    return db.user.create({ data, select: publicUserSelect });
  },
};
