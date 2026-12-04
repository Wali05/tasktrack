import type { Request, RequestHandler } from "express";
import { rateLimit, type Options } from "express-rate-limit";
import { TooManyRequestsError } from "../lib/errors.js";
import { normalizeEmail } from "../modules/auth/auth.schemas.js";

/*
 * Brute-force / credential-stuffing protection for the auth endpoints.
 *
 * These run after express.json() but before validation and the controller, so a
 * limited request is rejected with 429 before any bcrypt work happens.
 *
 * Each endpoint has two limiters:
 *   - per IP: caps total attempts (and bcrypt CPU) from one client.
 *   - per normalised email: caps attempts against one account from many IPs.
 *     For login only failed credential checks (401) count: malformed requests (400),
 *     rate-limited or rejected requests, server errors and successful logins don't,
 *     so nobody can lock an account out with junk requests that never reach bcrypt.
 *
 * Counters live in process memory (express-rate-limit's default MemoryStore). That is
 * correct for a single API instance; running several instances needs a shared store.
 */

const MINUTE = 60_000;

function emailKey(req: Request): string | undefined {
  const body: unknown = req.body;
  if (typeof body !== "object" || body === null || !("email" in body)) return undefined;
  const { email } = body;
  if (typeof email !== "string") return undefined;
  const normalized = normalizeEmail(email);
  return normalized.length > 0 && normalized.length <= 254 ? normalized : undefined;
}

const common: Partial<Options> = {
  standardHeaders: "draft-8",
  legacyHeaders: false,
  // Route 429s through the central error handler for the standard JSON error shape.
  handler: (_req, _res, next) => next(new TooManyRequestsError()),
};

function byIp(name: string, limit: number, windowMs: number): RequestHandler {
  // Default key generator: req.ip (honours TRUST_PROXY), with IPv6 addresses grouped by /56.
  return rateLimit({ ...common, identifier: name, limit, windowMs });
}

function byEmail(name: string, limit: number, windowMs: number, countOnlyStatus?: number): RequestHandler {
  return rateLimit({
    ...common,
    identifier: name,
    limit,
    windowMs,
    // When set, every response with any other status is refunded after it completes.
    ...(countOnlyStatus !== undefined && {
      skipSuccessfulRequests: true,
      requestWasSuccessful: (_req, res) => res.statusCode !== countOnlyStatus,
    }),
    // Requests without a usable email are only IP-limited; validation rejects them anyway.
    skip: (req) => emailKey(req) === undefined,
    keyGenerator: (req) => emailKey(req) ?? "",
  });
}

export const loginRateLimit: RequestHandler[] = [
  byIp("login-ip", 20, 15 * MINUTE),
  byEmail("login-email", 5, 15 * MINUTE, 401),
];

export const signupRateLimit: RequestHandler[] = [
  byIp("signup-ip", 10, 60 * MINUTE),
  byEmail("signup-email", 5, 60 * MINUTE),
];

/**
 * AI suggestions: per authenticated user (mount after requireAuth), so one account
 * can't burn the provider quota. Counted even when the fallback is used.
 */
export const suggestionRateLimit: RequestHandler = rateLimit({
  ...common,
  identifier: "suggest-user",
  limit: 10,
  windowMs: MINUTE,
  keyGenerator: (req) => {
    const userId = req.auth?.user.id;
    if (!userId) throw new Error("suggestionRateLimit must be mounted after requireAuth");
    return userId;
  },
});
