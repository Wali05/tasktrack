import bcrypt from "bcrypt";
import request from "supertest";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { app, createUser, PASSWORD, resetDb, type TestUser } from "./helpers.js";

/*
 * Rate-limit counters are in-memory and per module instance; Vitest gives each test file
 * fresh modules, so the counts below start from zero. Tests in this file run in order and
 * share one client IP, so every login request is tallied to check the per-IP limit exactly.
 */
let ipAttempts = 0;
const login = (body: object) => {
  ipAttempts++;
  return request(app).post("/api/auth/login").send(body);
};

let user: TestUser;
beforeAll(async () => {
  await resetDb();
  user = await createUser("Limited");
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("login rate limiting", () => {
  it("does not count malformed (400) requests against the account", async () => {
    for (let i = 0; i < 6; i++) {
      expect((await login({ email: user.email, password: 12345 })).status).toBe(400);
    }
    expect((await login({ email: user.email, password: PASSWORD })).status).toBe(200);
  });

  it("locks the account after 5 failed credential checks, before any bcrypt work", async () => {
    const compare = vi.spyOn(bcrypt, "compare");
    for (let i = 0; i < 5; i++) {
      expect((await login({ email: user.email, password: "wrong password" })).status).toBe(401);
    }
    expect(compare).toHaveBeenCalledTimes(5);
    compare.mockClear();
    const limited = await login({ email: ` ${user.email.toUpperCase()} `, password: PASSWORD });

    expect(limited.status).toBe(429); // even with the right password, normalised email
    expect(limited.body.error.code).toBe("RATE_LIMITED");
    expect(Number(limited.headers["retry-after"])).toBeGreaterThan(0);
    expect(compare).not.toHaveBeenCalled();
  });

  it("other accounts from the same IP are unaffected by one account's limit", async () => {
    const other = await createUser("Other");
    expect((await login({ email: other.email, password: PASSWORD })).status).toBe(200);
  });

  it("caps all attempts per IP at 20 per window, malformed ones included", async () => {
    while (ipAttempts < 20) {
      const res = await login({ email: `nobody${ipAttempts}@example.test`, password: "x" });
      expect(res.status).toBe(401);
    }
    const over = await login({ email: "nobody-else@example.test", password: "x" });
    expect(over.status).toBe(429);
    expect((await login({ email: 42 })).status).toBe(429);
  });
});
