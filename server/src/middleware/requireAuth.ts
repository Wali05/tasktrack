import type { NextFunction, Request, Response } from "express";
import { UnauthorizedError } from "../lib/errors.js";
import { authService } from "../modules/auth/auth.service.js";
import { clearSessionCookie, readSessionToken } from "../modules/auth/session.cookie.js";

/** Rejects with 401 unless the request carries a valid, unexpired session cookie. */
export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const token = readSessionToken(req);
  if (!token) throw new UnauthorizedError();

  const auth = await authService.authenticate(token);
  if (!auth) {
    clearSessionCookie(res);
    throw new UnauthorizedError("Session is invalid or has expired");
  }

  req.auth = auth;
  next();
}
