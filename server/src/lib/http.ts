import type { Request } from "express";
import type { AuthContext } from "../types/auth.js";
import { UnauthorizedError } from "./errors.js";

/** Returns the authenticated context set by requireAuth; throws if the route was not protected. */
export function getAuth(req: Request): AuthContext {
  if (!req.auth) throw new UnauthorizedError();
  return req.auth;
}
