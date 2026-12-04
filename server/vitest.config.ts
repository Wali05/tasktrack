import { defineConfig } from "vitest/config";
import { assertTestDatabase, MOCK_AI_KEY, MOCK_AI_PORT, TEST_DATABASE_URL } from "./test/testEnv.js";

assertTestDatabase(TEST_DATABASE_URL);

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    globalSetup: ["test/globalSetup.ts"],
    setupFiles: ["test/setup.ts"],
    // One real database: files run one after another, each resetting its own state.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 60_000,
    env: {
      NODE_ENV: "test",
      DATABASE_URL: TEST_DATABASE_URL,
      CLIENT_ORIGINS: "http://localhost:5173",
      TRUST_PROXY: "false",
      SESSION_TTL_DAYS: "7",
      // The provider is a local HTTP server started by the suggestion tests.
      AI_BASE_URL: `http://127.0.0.1:${MOCK_AI_PORT}/v1`,
      AI_API_KEY: MOCK_AI_KEY,
      AI_MODEL: "test-model",
      AI_TIMEOUT_MS: "300",
    },
  },
});
