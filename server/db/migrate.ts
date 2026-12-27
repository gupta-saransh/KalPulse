import { migrate } from "drizzle-orm/cockroach/migrator";
import type { Db } from "./client.js";

export async function runMigrations(db: Db): Promise<void> {
  await migrate(db, { migrationsFolder: "drizzle" });
}
