import { z } from "zod";

const email = z
  .string({ error: "Email is required" })
  .trim()
  .toLowerCase()
  .pipe(z.email("Must be a valid email address").max(254, "Email is too long"));

export const signupSchema = z.object({
  email,
  name: z.string({ error: "Name is required" }).trim().min(1, "Name is required").max(100, "Name must be at most 100 characters"),
  // bcrypt only uses the first 72 bytes; cap length so nothing is silently truncated.
  password: z
    .string({ error: "Password is required" })
    .min(8, "Password must be at least 8 characters")
    .refine((p) => Buffer.byteLength(p, "utf8") <= 72, "Password must be at most 72 bytes"),
});

export const loginSchema = z.object({
  email,
  // No strength rules here: validating them would leak password policy, not accounts,
  // but there's no reason to reject a login attempt for format.
  password: z.string({ error: "Password is required" }).min(1, "Password is required").max(1024),
});

export type SignupInput = z.infer<typeof signupSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
