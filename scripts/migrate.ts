import { createDb } from "../server/db/client.js";
import { runMigrations } from "../server/db/migrate.js";
import { loadEnv } from "./lib/env.js";

loadEnv();
if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set in .env");
  process.exit(1);
}
const db = createDb(process.env.DATABASE_URL, 1);
try {
  await runMigrations(db, (step) => console.log(step));
  console.log("The database is up to date.");
} catch (error) {
  const cause = (error as { cause?: Error }).cause ?? (error as Error);
  console.error("Migration failed:", (cause as { code?: string }).code ?? "", cause.message);
  process.exitCode = 1;
} finally {
  await db.$client.end();
}
