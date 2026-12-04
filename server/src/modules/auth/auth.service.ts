import { Prisma } from "../../generated/prisma/client.js";
import { env } from "../../config/env.js";
import { withTransaction, type DbClient } from "../../db/prisma.js";
import { ConflictError, UnauthorizedError } from "../../lib/errors.js";
import { burnPasswordCheck, hashPassword, verifyPassword } from "../../lib/password.js";
import { generateSessionToken, hashSessionToken } from "../../lib/sessionToken.js";
import { sessionRepository } from "../../repositories/session.repository.js";
import { userRepository } from "../../repositories/user.repository.js";
import type { AuthContext, PublicUser } from "../../types/auth.js";
import type { LoginInput, SignupInput } from "./auth.schemas.js";

export interface IssuedSession {
  token: string;
  expiresAt: Date;
}

const INVALID_CREDENTIALS = "Invalid email or password";

async function issueSession(userId: string, db?: DbClient): Promise<IssuedSession> {
  const token = generateSessionToken();
  const expiresAt = new Date(Date.now() + env.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);
  await sessionRepository.create({ tokenHash: hashSessionToken(token), userId, expiresAt }, db);
  return { token, expiresAt };
}

export const authService = {
  async signup(input: SignupInput): Promise<{ user: PublicUser; session: IssuedSession }> {
    // Hash outside the transaction so no DB connection is held during bcrypt work.
    const passwordHash = await hashPassword(input.password);
    try {
      // User and first session commit together: if the session insert fails, no
      // orphaned account is left behind to block the retry with a 409.
      return await withTransaction(async (tx) => {
        const user = await userRepository.create({ email: input.email, name: input.name, passwordHash }, tx);
        return { user, session: await issueSession(user.id, tx) };
      });
    } catch (err) {
      // Unique violation on users.email — also covers concurrent signups racing each other.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        throw new ConflictError("An account with this email already exists");
      }
      throw err;
    }
  },

  async login(input: LoginInput): Promise<{ user: PublicUser; session: IssuedSession }> {
    const record = await userRepository.findByEmailWithHash(input.email);
    if (!record) {
      await burnPasswordCheck(input.password);
      throw new UnauthorizedError(INVALID_CREDENTIALS);
    }
    const { passwordHash, ...user } = record;
    if (!(await verifyPassword(input.password, passwordHash))) {
      throw new UnauthorizedError(INVALID_CREDENTIALS);
    }
    return { user, session: await issueSession(user.id) };
  },

  /** Resolves a raw cookie token to an auth context, or null if missing/invalid/expired. */
  async authenticate(token: string): Promise<AuthContext | null> {
    const session = await sessionRepository.findByTokenHash(hashSessionToken(token));
    if (!session) return null;
    if (session.expiresAt.getTime() <= Date.now()) {
      await sessionRepository.deleteById(session.id);
      return null;
    }
    return { user: session.user, sessionId: session.id };
  },

  async logout(token: string): Promise<void> {
    await sessionRepository.deleteByTokenHash(hashSessionToken(token));
  },
};
