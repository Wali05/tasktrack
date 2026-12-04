import { describe, expect, it } from "vitest";
import { parseEnv } from "../src/config/env.js";
import { createFieldErrors } from "../src/lib/errors.js";
import { cachedTimeZoneCount, isKnownTimeZone, localDayRange } from "../src/lib/timezone.js";
import { tidyInput } from "../src/modules/tasks/taskText.js";

const base = { DATABASE_URL: "postgresql://x/y", CLIENT_ORIGINS: "https://app.example.com" };

describe("environment", () => {
  it("refuses a non-https AI_BASE_URL in production", () => {
    const res = parseEnv({ ...base, NODE_ENV: "production", AI_BASE_URL: "http://ai.example.com/v1", AI_API_KEY: "k", AI_MODEL: "m" });
    expect(res.success).toBe(false);
    if (!res.success) expect(res.fieldErrors.AI_BASE_URL).toEqual(["AI_BASE_URL must use https in production"]);
  });

  it("accepts https in production, and http outside production", () => {
    const prod = parseEnv({ ...base, NODE_ENV: "production", AI_BASE_URL: "https://ai.example.com/v1/", AI_API_KEY: "k", AI_MODEL: "m" });
    expect(prod.success && prod.env.ai).toEqual({ baseUrl: "https://ai.example.com/v1", apiKey: "k", model: "m", timeoutMs: 8000 });
    const dev = parseEnv({ ...base, NODE_ENV: "development", AI_BASE_URL: "http://localhost:9999/v1", AI_API_KEY: "k", AI_MODEL: "m" });
    expect(dev.success).toBe(true);
  });

  it("treats empty AI settings as not configured", () => {
    const res = parseEnv({ ...base, AI_BASE_URL: "", AI_API_KEY: "", AI_MODEL: "" });
    expect(res.success && res.env.ai).toBeNull();
  });

  it("requires CLIENT_ORIGINS in production and rejects TRUST_PROXY=true", () => {
    expect(parseEnv({ DATABASE_URL: "x", NODE_ENV: "production" }).success).toBe(false);
    expect(parseEnv({ ...base, TRUST_PROXY: "true" }).success).toBe(false);
    expect(parseEnv({ ...base, CLIENT_ORIGINS: "https://app.example.com/" }).success).toBe(false);
  });
});

describe("timezone cache", () => {
  it("stores one entry per canonical zone however the name is spelled", () => {
    expect(isKnownTimeZone("Asia/Kolkata")).toBe(true);
    const before = cachedTimeZoneCount();
    const variants = new Set<string>();
    for (let i = 0; i < 2 ** 12 && variants.size < 300; i++) {
      variants.add([..."asia/kolkata"].map((c, j) => ((i >> j) & 1 ? c.toUpperCase() : c)).join(""));
    }
    for (const v of [...variants, "Asia/Calcutta", "ASIA/CALCUTTA"]) expect(isKnownTimeZone(v)).toBe(true);
    expect(cachedTimeZoneCount() - before).toBeLessThanOrEqual(1);
  });

  it("stays bounded even across every known zone", () => {
    for (const tz of Intl.supportedValuesOf("timeZone")) isKnownTimeZone(tz);
    expect(cachedTimeZoneCount()).toBeLessThanOrEqual(512);
  });

  it("computes local days at the edges", () => {
    const now = new Date("2026-12-04T06:56:00Z");
    expect(localDayRange("Pacific/Kiritimati", now)).toMatchObject({ date: "2026-12-04", start: new Date("2026-12-03T10:00:00Z") });
    expect(localDayRange("Pacific/Pago_Pago", now).date).toBe("2026-12-03");
    const fallBack = localDayRange("Europe/Berlin", new Date("2026-10-25T12:00:00Z"));
    expect(fallBack.end.getTime() - fallBack.start.getTime()).toBe(25 * 3_600_000);
    // DST starts at local midnight in Santiago: the day begins at 01:00 local.
    expect(localDayRange("America/Santiago", new Date("2026-09-06T12:00:00Z")).start).toEqual(new Date("2026-09-06T04:00:00Z"));
    expect(isKnownTimeZone("Mars/Olympus")).toBe(false);
  });
});

describe("field errors", () => {
  it("has no prototype, so inherited names are ordinary keys", () => {
    const fields = createFieldErrors();
    expect(Object.getPrototypeOf(fields)).toBeNull();
    for (const key of ["toString", "constructor", "__proto__"]) (fields[key] ??= []).push("Unknown field");
    expect(JSON.parse(JSON.stringify(fields))).toEqual({ toString: ["Unknown field"], constructor: ["Unknown field"], ["__proto__"]: ["Unknown field"] });
  });
});

describe("fallback tidy-up", () => {
  it("derives a title from the first sentence and keeps the rest as description", () => {
    expect(tidyInput("  call the dentist tomorrow  ")).toEqual({ title: "Call the dentist tomorrow", description: null });
    expect(tidyInput("buy milk\nand eggs")).toEqual({ title: "Buy milk", description: "buy milk\nand eggs" });
    expect(tidyInput("x".repeat(200)).title.length).toBeLessThanOrEqual(80);
  });
});
