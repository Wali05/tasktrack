import { z } from "zod";
import { TaskStatus } from "../../generated/prisma/enums.js";
import { normalizeInline, normalizeMultiline, stripUnsafe } from "../../lib/text.js";

export const LIMITS = {
  naturalLanguageInput: 1000,
  title: 200,
  description: 2000,
} as const;

export const taskStatusSchema = z.enum(TaskStatus, { error: "Must be one of PENDING, IN_PROGRESS, COMPLETED" });

export const naturalLanguageInputSchema = z
  .string({ error: "Natural-language input is required" })
  .transform(stripUnsafe)
  .pipe(
    z
      .string()
      .min(1, "Natural-language input is required")
      .max(LIMITS.naturalLanguageInput, `Must be at most ${LIMITS.naturalLanguageInput} characters`),
  );

const titleSchema = z
  .string({ error: "Title must be a string" })
  .transform(normalizeInline)
  .pipe(z.string().min(1, "Title cannot be empty").max(LIMITS.title, `Title must be at most ${LIMITS.title} characters`));

/** Empty or whitespace-only descriptions are stored as null. */
const descriptionSchema = z
  .string({ error: "Description must be a string or null" })
  .transform(normalizeMultiline)
  .pipe(z.string().max(LIMITS.description, `Description must be at most ${LIMITS.description} characters`))
  .transform((v) => (v === "" ? null : v))
  .nullable();

export const createTaskSchema = z.strictObject({
  naturalLanguageInput: naturalLanguageInputSchema,
  // Usually the (possibly edited) suggestion; derived from the input when omitted.
  title: titleSchema.optional(),
  description: descriptionSchema.optional(),
});

export const updateTaskSchema = z
  .strictObject({
    title: titleSchema.optional(),
    description: descriptionSchema.optional(),
    status: taskStatusSchema.optional(),
  })
  .refine((v) => v.title !== undefined || v.description !== undefined || v.status !== undefined, {
    message: "Provide at least one of title, description, status",
  });

export const listTasksQuerySchema = z.strictObject({
  status: taskStatusSchema.optional(),
});

export const suggestTaskSchema = z.strictObject({
  naturalLanguageInput: naturalLanguageInputSchema,
});

export type CreateTaskInput = z.infer<typeof createTaskSchema>;
export type UpdateTaskInput = z.infer<typeof updateTaskSchema>;
