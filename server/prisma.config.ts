import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";

// Prisma 7 no longer auto-loads .env; use Node's built-in loader (no dotenv dependency).
if (existsSync(".env")) process.loadEnvFile(".env");

// Read the URL leniently: `prisma generate` (run on postinstall, e.g. in CI or a
// client-only deploy) must work without a database. Commands that actually need one
// (migrate, db, studio) fail with Prisma's own "datasource.url is required" error.
// Prisma's env() helper would throw at config load time and break generate.
const databaseUrl = process.env.DATABASE_URL;

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  ...(databaseUrl ? { datasource: { url: databaseUrl } } : {}),
});
