/*
 * Test configuration shared by vitest.config.ts (environment for test workers) and the
 * global setup (database creation/migration). Override with TEST_DATABASE_URL.
 */
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgresql://tasktrack:tasktrack@127.0.0.1:5432/tasktrack_test";

/** Refuse anything that isn't clearly a disposable test database: tests TRUNCATE tables. */
export function assertTestDatabase(url: string): string {
  const name = decodeURIComponent(new URL(url).pathname.replace(/^\//, ""));
  assertTestDatabaseName(name);
  return name;
}

export function assertTestDatabaseName(name: string): void {
  if (!name.endsWith("_test")) {
    throw new Error(`Refusing to run tests against database "${name}": its name must end in "_test".`);
  }
}

/** Port of the in-process mock AI provider (test/suggestion.test.ts). */
export const MOCK_AI_PORT = Number(process.env.TEST_AI_PORT ?? 47231);
export const MOCK_AI_KEY = "sk-test-SECRET-do-not-log";
