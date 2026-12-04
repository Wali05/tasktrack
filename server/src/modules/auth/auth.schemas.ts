import { z } from "zod";

/** Must match the normalisation used for rate-limit keys (see middleware/rateLimit.ts). */
export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

const email = z
  .string({ error: "Email is required" })
  .transform(normalizeEmail)
  .pipe(z.email("Must be a valid email address").max(254, "Email is too long"));

// bcrypt only uses the first 72 bytes of its input. Enforce the cap on BOTH signup
// and login: otherwise any string sharing the first 72 bytes of a stored password
// would authenticate (e.g. a 72-byte password plus an arbitrary suffix).
const BCRYPT_MAX_BYTES = 72;
const withinBcryptLimit = (p: string) => Buffer.byteLength(p, "utf8") <= BCRYPT_MAX_BYTES;
const TOO_LONG = `Password must be at most ${BCRYPT_MAX_BYTES} bytes`;

export const signupSchema = z.object({
  email,
  name: z.string({ error: "Name is required" }).trim().min(1, "Name is required").max(100, "Name must be at most 100 characters"),
  password: z
    .string({ error: "Password is required" })
    .min(8, "Password must be at least 8 characters")
    .refine(withinBcryptLimit, TOO_LONG),
});

export const loginSchema = z.object({
  email,
  // No strength rules on login, only presence and the bcrypt byte cap.
  password: z
    .string({ error: "Password is required" })
    .min(1, "Password is required")
    .refine(withinBcryptLimit, TOO_LONG),
});

export type SignupInput = z.infer<typeof signupSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
