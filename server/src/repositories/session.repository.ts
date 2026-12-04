import { prisma } from "../db/prisma.js";
import { publicUserSelect } from "./user.repository.js";

export const sessionRepository = {
  create(data: { tokenHash: string; userId: string; expiresAt: Date }) {
    return prisma.session.create({ data, select: { id: true, expiresAt: true } });
  },

  findByTokenHash(tokenHash: string) {
    return prisma.session.findUnique({
      where: { tokenHash },
      select: { id: true, expiresAt: true, user: { select: publicUserSelect } },
    });
  },

  async deleteById(id: string): Promise<void> {
    await prisma.session.deleteMany({ where: { id } });
  },

  async deleteByTokenHash(tokenHash: string): Promise<void> {
    await prisma.session.deleteMany({ where: { tokenHash } });
  },
};
