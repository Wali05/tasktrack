import type { Request, Response } from "express";
import { getAuth } from "../../lib/http.js";
import { parseBody } from "../../lib/validate.js";
import { loginSchema, signupSchema } from "./auth.schemas.js";
import { authService } from "./auth.service.js";
import { clearSessionCookie, readSessionToken, setSessionCookie } from "./session.cookie.js";

export const authController = {
  async signup(req: Request, res: Response): Promise<void> {
    const input = parseBody(signupSchema, req);
    const { user, session } = await authService.signup(input);
    setSessionCookie(res, session.token, session.expiresAt);
    res.status(201).json({ user });
  },

  async login(req: Request, res: Response): Promise<void> {
    const input = parseBody(loginSchema, req);
    const { user, session } = await authService.login(input);
    // Rotate: drop any session the client already held before issuing the new one.
    const previous = readSessionToken(req);
    if (previous) await authService.logout(previous);
    setSessionCookie(res, session.token, session.expiresAt);
    res.status(200).json({ user });
  },

  async logout(req: Request, res: Response): Promise<void> {
    const token = readSessionToken(req);
    if (token) await authService.logout(token);
    clearSessionCookie(res);
    res.status(204).end();
  },

  me(req: Request, res: Response): void {
    res.status(200).json({ user: getAuth(req).user });
  },
};
