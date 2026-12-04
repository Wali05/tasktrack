import { z } from "zod";
import { isKnownTimeZone } from "../../lib/timezone.js";

/**
 * IANA zone names only ("Europe/Berlin", "America/Argentina/Buenos_Aires", "UTC").
 * Raw offsets like "+05:30" are rejected by shape: send the zone name, e.g. from
 * Intl.DateTimeFormat().resolvedOptions().timeZone. Legacy aliases such as
 * "Asia/Calcutta" are accepted.
 */
const IANA_SHAPE = /^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+){0,2}$/;

export const timezoneSchema = z
  .string({ error: "timezone is required (IANA name, e.g. Europe/Berlin)" })
  .trim()
  .max(64, "timezone is too long")
  .regex(IANA_SHAPE, "Must be an IANA time zone name, e.g. Europe/Berlin")
  .refine(isKnownTimeZone, "Unknown time zone");

export const summaryQuerySchema = z.strictObject({ timezone: timezoneSchema });
