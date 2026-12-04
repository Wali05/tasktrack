import type { RequestHandler } from "express";
import { ForbiddenError } from "../lib/errors.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function rejected(): ForbiddenError {
  return new ForbiddenError("Cross-origin request rejected", "ORIGIN_NOT_ALLOWED");
}

/**
 * CSRF defence in depth on top of SameSite=Lax: state-changing requests must come
 * from an allowlisted origin.
 *
 * - Origin present  -> must be allowlisted exactly ("null" is never allowed).
 * - Else Referer    -> its origin must be allowlisted.
 * - Neither present -> allowed. Browsers always send Origin on cross-origin
 *   POST/PUT/PATCH/DELETE (and on same-origin fetches with those methods), so a
 *   request with neither header isn't a browser-driven cross-site request; this
 *   keeps curl and server-to-server clients working.
 *
 * Works unchanged behind the Vite dev proxy and a Vercel rewrite: both forward the
 * browser's Origin header, which is the client origin we allowlist.
 */
export function requireTrustedOrigin(allowedOrigins: readonly string[]): RequestHandler {
  const allowed = new Set(allowedOrigins);

  return (req, _res, next) => {
    if (SAFE_METHODS.has(req.method)) return next();

    const origin = req.get("origin");
    if (origin !== undefined) {
      return allowed.has(origin) ? next() : next(rejected());
    }

    const referer = req.get("referer");
    if (referer !== undefined) {
      let refererOrigin: string;
      try {
        refererOrigin = new URL(referer).origin;
      } catch {
        return next(rejected());
      }
      return allowed.has(refererOrigin) ? next() : next(rejected());
    }

    next();
  };
}
