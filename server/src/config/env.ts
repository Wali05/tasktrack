import { existsSync } from "node:fs";
import { z } from "zod";

/** Comma-separated list of exact origins, e.g. "https://app.example.com,http://localhost:5173". */
const originList = z
  .string()
  .transform((raw) => raw.split(",").map((s) => s.trim()).filter(Boolean))
  .pipe(
    z
      .array(
        z.string().refine((value) => {
          try {
            return new URL(value).origin === value;
          } catch {
            return false;
          }
        }, "Each origin must be scheme://host[:port] with no path or trailing slash"),
      )
      .min(1, "At least one origin is required"),
  );

/**
 * Express "trust proxy": a hop count ("1"), "false", or an IP/subnet/preset list
 * ("loopback, 10.0.0.0/8"). "true" is rejected: it trusts any X-Forwarded-For,
 * which would let clients spoof their IP and bypass per-IP rate limits.
 */
const trustProxy = z
  .string()
  .trim()
  .refine((v) => v.toLowerCase() !== "true", 'TRUST_PROXY=true is unsafe; use a hop count such as "1"')
  .transform((v): number | string | false =>
    v === "" || v.toLowerCase() === "false" ? false : /^\d+$/.test(v) ? Number(v) : v,
  );

/** Treat unset and empty ("AI_API_KEY=") the same, so placeholders in .env don't count as configured. */
const optionalString = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? v : undefined));

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().positive().default(4000),
    DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
    SESSION_TTL_DAYS: z.coerce.number().int().positive().default(7),
    CLIENT_ORIGINS: originList.optional(),
    TRUST_PROXY: trustProxy.default(false),
    // OpenAI-compatible chat completions provider for task suggestions. All three must be
    // set for AI suggestions to be attempted; otherwise the endpoint uses its fallback.
    AI_BASE_URL: optionalString.pipe(z.url("AI_BASE_URL must be a URL").optional()),
    AI_API_KEY: optionalString,
    AI_MODEL: optionalString,
    AI_TIMEOUT_MS: z.coerce.number().int().min(100).max(60_000).default(8_000),
  })
  .transform((e, ctx) => {
    if (!e.CLIENT_ORIGINS && e.NODE_ENV === "production") {
      ctx.addIssue({ code: "custom", path: ["CLIENT_ORIGINS"], message: "CLIENT_ORIGINS is required in production" });
      return z.NEVER;
    }
    // The bearer key is sent to AI_BASE_URL; in production it must never travel in clear text.
    if (e.NODE_ENV === "production" && e.AI_BASE_URL && new URL(e.AI_BASE_URL).protocol !== "https:") {
      ctx.addIssue({ code: "custom", path: ["AI_BASE_URL"], message: "AI_BASE_URL must use https in production" });
      return z.NEVER;
    }
    const { AI_BASE_URL, AI_API_KEY, AI_MODEL, AI_TIMEOUT_MS, ...rest } = e;
    return {
      ...rest,
      CLIENT_ORIGINS: e.CLIENT_ORIGINS ?? ["http://localhost:5173"],
      ai:
        AI_BASE_URL && AI_API_KEY && AI_MODEL
          ? { baseUrl: AI_BASE_URL.replace(/\/+$/, ""), apiKey: AI_API_KEY, model: AI_MODEL, timeoutMs: AI_TIMEOUT_MS }
          : null,
    };
  });

export type Env = z.output<typeof envSchema>;

/** Pure parser (no side effects), exported for tests. */
export function parseEnv(source: Record<string, string | undefined>) {
  const result = envSchema.safeParse(source);
  return result.success
    ? ({ success: true, env: result.data } as const)
    : ({
        success: false,
        // Widened: issues added in the transform step (e.g. AI_BASE_URL) aren't in the inferred keys.
        fieldErrors: z.flattenError(result.error).fieldErrors as Record<string, string[] | undefined>,
      } as const);
}

// Load server/.env if present (Node's loader never overrides variables already set).
// Skipped under test so a test run can never pick up the development database.
if (process.env.NODE_ENV !== "test" && existsSync(".env")) process.loadEnvFile(".env");

const parsed = parseEnv(process.env);
if (!parsed.success) {
  console.error("Invalid environment configuration:", parsed.fieldErrors);
  process.exit(1);
}

export const env: Env = parsed.env;
export const isProduction = env.NODE_ENV === "production";
