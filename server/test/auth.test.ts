import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "../src/db/prisma.js";
import { app, as, createUser, ORIGIN, parseSetCookie, PASSWORD, resetDb } from "./helpers.js";

beforeEach(resetDb);

const signup = (body: object) => request(app).post("/api/auth/signup").send(body);
const login = (body: object) => request(app).post("/api/auth/login").send(body);

describe("signup", () => {
  it("creates the account, signs in, and sets a hardened session cookie", async () => {
    const res = await signup({ email: "  Ada@Example.TEST ", name: "Ada", password: PASSWORD });
    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({ email: "ada@example.test", name: "Ada" });
    expect(res.body.user).not.toHaveProperty("passwordHash");

    const cookie = parseSetCookie(res.headers["set-cookie"]);
    expect(cookie).not.toBeNull();
    expect(cookie!.value).toMatch(/^[A-Za-z0-9_-]{43}$/); // 256-bit base64url token
    expect(cookie!.attributes.get("httponly")).toBe(true);
    expect(cookie!.attributes.get("samesite")).toBe("Lax");
    expect(cookie!.attributes.get("path")).toBe("/");
    expect(cookie!.attributes.has("secure")).toBe(false); // not production
    const expires = new Date(String(cookie!.attributes.get("expires"))).getTime();
    expect(expires - Date.now()).toBeGreaterThan(6.9 * 86_400_000);

    // Only a hash of the token is stored.
    const session = await prisma.session.findFirstOrThrow();
    expect(session.tokenHash).not.toBe(cookie!.value);
    expect(session.tokenHash).toMatch(/^[0-9a-f]{64}$/);

    const me = await request(app).get("/api/auth/me").set("Cookie", `tasktrack_sid=${cookie!.value}`);
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe("ada@example.test");
  });

  it("returns 409 for a duplicate email, ignoring case and spaces", async () => {
    await signup({ email: "dup@example.test", name: "A", password: PASSWORD });
    const res = await signup({ email: " DUP@example.test", name: "B", password: PASSWORD });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("CONFLICT");
  });

  it("returns 400 with field-level details", async () => {
    const res = await signup({ email: "nope", password: "short" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(Object.keys(res.body.error.fields).sort()).toEqual(["email", "name", "password"]);
  });
});

describe("production cookie", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("adds Secure when NODE_ENV=production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("AI_BASE_URL", ""); // production requires https for the AI provider
    vi.resetModules();
    const { createApp } = await import("../src/app.js");
    const db = await import("../src/db/prisma.js");
    try {
      const res = await request(createApp())
        .post("/api/auth/signup")
        .send({ email: "prod@example.test", name: "P", password: PASSWORD });
      expect(res.status).toBe(201);
      const cookie = parseSetCookie(res.headers["set-cookie"]);
      expect(cookie!.attributes.get("secure")).toBe(true);
      expect(cookie!.attributes.get("httponly")).toBe(true);
      expect(cookie!.attributes.get("samesite")).toBe("Lax");
    } finally {
      await db.closeDatabase();
    }
  });
});

describe("login", () => {
  it("signs in with correct credentials", async () => {
    const user = await createUser("Lin");
    const res = await login({ email: user.email.toUpperCase(), password: PASSWORD });
    expect(res.status).toBe(200);
    expect(parseSetCookie(res.headers["set-cookie"])).not.toBeNull();
  });

  it("does not reveal whether the email exists", async () => {
    const user = await createUser("Lin");
    const wrongPassword = await login({ email: user.email, password: "wrong password" });
    const unknownEmail = await login({ email: "ghost@example.test", password: "wrong password" });
    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body).toEqual(unknownEmail.body);
    expect(wrongPassword.body.error.message).toBe("Invalid email or password");
  });

  it("rejects passwords over bcrypt's 72-byte limit instead of truncating them", async () => {
    const long = "a".repeat(72);
    const res = await signup({ email: "long@example.test", name: "L", password: long });
    expect(res.status).toBe(201);
    expect((await login({ email: "long@example.test", password: long })).status).toBe(200);
    const withSuffix = await login({ email: "long@example.test", password: `${long}anything` });
    expect(withSuffix.status).toBe(400);
    expect(withSuffix.body.error.fields.password).toEqual(["Password must be at most 72 bytes"]);
  });

  it("rotates the session: a cookie held before login stops working", async () => {
    const user = await createUser("Rot");
    const res = await request(app).post("/api/auth/login").set("Cookie", user.cookie).send({ email: user.email, password: PASSWORD });
    expect(res.status).toBe(200);
    expect((await as(user).get("/api/auth/me")).status).toBe(401);
  });
});

describe("sessions", () => {
  it("logout deletes the session server-side and clears the cookie", async () => {
    const user = await createUser("Out");
    expect((await as(user).get("/api/auth/me")).status).toBe(200);

    const res = await as(user).post("/api/auth/logout");
    expect(res.status).toBe(204);
    const cleared = parseSetCookie(res.headers["set-cookie"]);
    expect(cleared!.value).toBe("");
    expect(new Date(String(cleared!.attributes.get("expires"))).getTime()).toBeLessThan(Date.now());

    // Replaying the old cookie no longer works, and the row is gone.
    expect((await as(user).get("/api/auth/me")).status).toBe(401);
    expect(await prisma.session.count({ where: { userId: user.id } })).toBe(0);
  });

  it("logout without a session is idempotent", async () => {
    expect((await request(app).post("/api/auth/logout")).status).toBe(204);
  });

  it("an expired session is rejected and removed", async () => {
    const user = await createUser("Exp");
    await prisma.session.updateMany({ where: { userId: user.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const res = await as(user).get("/api/auth/me");
    expect(res.status).toBe(401);
    expect(await prisma.session.count({ where: { userId: user.id } })).toBe(0);
  });

  it("rejects missing and forged cookies with 401", async () => {
    expect((await request(app).get("/api/auth/me")).status).toBe(401);
    const forged = await request(app).get("/api/auth/me").set("Cookie", "tasktrack_sid=forged");
    expect(forged.status).toBe(401);
    expect(forged.body.error.code).toBe("UNAUTHORIZED");
  });
});

describe("origin check (CSRF defence in depth)", () => {
  it("rejects a cross-origin logout and leaves the session intact", async () => {
    const user = await createUser("Csrf");
    const res = await as(user).post("/api/auth/logout").set("Origin", "https://evil.example");
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("ORIGIN_NOT_ALLOWED");
    expect((await as(user).get("/api/auth/me")).status).toBe(200);
  });

  it.each([
    ["Origin", "null"],
    ["Origin", "http://localhost:5173/"],
    ["Origin", "http://localhost:5174"],
    ["Referer", "https://evil.example/page"],
    ["Referer", "not a url"],
  ])("rejects %s: %s on state-changing requests", async (header, value) => {
    const user = await createUser("Csrf");
    const res = await as(user).post("/api/tasks", { naturalLanguageInput: "x" }).set(header, value);
    expect(res.status).toBe(403);
    expect(await prisma.task.count()).toBe(0);
  });

  it("allows the configured origin, an allowed Referer, and non-browser clients", async () => {
    const user = await createUser("Csrf");
    expect((await as(user).post("/api/tasks", { naturalLanguageInput: "a" }).set("Origin", ORIGIN)).status).toBe(201);
    expect((await as(user).post("/api/tasks", { naturalLanguageInput: "b" }).set("Referer", `${ORIGIN}/tasks`)).status).toBe(201);
    expect((await as(user).post("/api/tasks", { naturalLanguageInput: "c" })).status).toBe(201);
  });

  it("does not block safe methods from other origins", async () => {
    const user = await createUser("Csrf");
    expect((await as(user).get("/api/tasks").set("Origin", "https://evil.example")).status).toBe(200);
  });

  it("sends credentialed CORS headers only to the configured origin", async () => {
    const allowed = await request(app).get("/api/health").set("Origin", ORIGIN);
    expect(allowed.headers["access-control-allow-origin"]).toBe(ORIGIN);
    expect(allowed.headers["access-control-allow-credentials"]).toBe("true");
    const evil = await request(app).get("/api/health").set("Origin", "https://evil.example");
    expect(evil.headers["access-control-allow-origin"]).toBeUndefined();
  });
});

describe("validation and error shape", () => {
  it.each(["toString", "constructor", "__proto__", "hasOwnProperty", "valueOf"])(
    "an unknown field named %s is a 400, not a 500",
    async (key) => {
      const user = await createUser("Proto");
      const res = await request(app)
        .post("/api/tasks")
        .set("Cookie", user.cookie)
        .set("Content-Type", "application/json")
        .send(`{"naturalLanguageInput":"x","${key}":1}`);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
      expect(Object.hasOwn(res.body.error.fields, key)).toBe(true);
      expect(res.body.error.fields[key]).toEqual(["Unknown field"]);
    },
  );

  it("malformed JSON is a 400 with the standard shape", async () => {
    const res = await request(app).post("/api/auth/login").set("Content-Type", "application/json").send("{bad");
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: { code: "INVALID_JSON", message: "Request body is not valid JSON" } });
  });

  it("unknown routes are a JSON 404", async () => {
    const res = await request(app).get("/api/nope");
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
  });

  it("sets security headers", async () => {
    const res = await request(app).get("/api/health");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["content-security-policy"]).toBeDefined();
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });
});
