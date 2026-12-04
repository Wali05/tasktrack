import type { AuthContext } from "./auth.js";

declare global {
  namespace Express {
    interface Request {
      /** Set by requireAuth. Use getAuth(req) in handlers for a non-optional value. */
      auth?: AuthContext;
    }
  }
}

export {};
