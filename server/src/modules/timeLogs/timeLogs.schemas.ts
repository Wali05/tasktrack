import { z } from "zod";

const instant = z.iso
  .datetime({ offset: true, error: "Must be an ISO 8601 date-time with a time zone, e.g. 2026-12-04T09:30:00Z" })
  .transform((v) => new Date(v));

/** Only stopped entries can be edited; at least one bound must be given. */
export const updateTimeLogSchema = z
  .strictObject({
    startTime: instant.optional(),
    endTime: instant.optional(),
  })
  .refine((v) => v.startTime !== undefined || v.endTime !== undefined, {
    message: "Provide startTime and/or endTime",
  });

export type UpdateTimeLogInput = z.infer<typeof updateTimeLogSchema>;
