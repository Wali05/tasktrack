import { prisma } from "../db/prisma.js";
import type { PublicUser } from "../types/auth.js";

/** Columns safe to return to clients — never includes passwordHash. */
export const publicUserSelect = {
  id: true,
  email: true,
  name: true,
  createdAt: true,
} as const;

export const userRepository = {
  findByEmailWithHash(email: string) {
    return prisma.user.findUnique({
      where: { email },
      select: { ...publicUserSelect, passwordHash: true },
    });
  },

  create(data: { email: string; name: string; passwordHash: string }): Promise<PublicUser> {
    return prisma.user.create({ data, select: publicUserSelect });
  },
};
