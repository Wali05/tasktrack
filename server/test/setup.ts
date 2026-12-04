import { afterAll } from "vitest";
import { closeDatabase } from "../src/db/prisma.js";
import { assertTestDatabase } from "./testEnv.js";

// Belt and braces: the app's connection must point at the test database.
assertTestDatabase(process.env.DATABASE_URL ?? "");

afterAll(async () => {
  await closeDatabase();
});
