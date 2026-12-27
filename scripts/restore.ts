import { readFile } from "node:fs/promises";
import path from "node:path";
import { createDb } from "../server/db/client.js";
import { runMigrations } from "../server/db/migrate.js";
import { createPhotoStore } from "../server/lib/photos.js";
import { restoreAll, type Dump } from "./lib/dump.js";
import { loadEnv } from "./lib/env.js";

/** Puts a backup folder into an empty database. */
loadEnv();
const folder = process.argv[2];
if (!folder || !process.env.DATABASE_URL) {
  console.error("Usage: npm run restore -- data/backups/<folder>, with DATABASE_URL set to an empty database");
  process.exit(1);
}
const db = createDb(process.env.DATABASE_URL, 1);
try {
  const dump = JSON.parse(await readFile(path.join(folder, "data.json"), "utf8")) as Dump;
  await runMigrations(db);
  await restoreAll(db, dump);
  const store = createPhotoStore();
  let photos = 0;
  for (const meal of dump.tables.meals ?? []) {
    if (typeof meal.photoPath !== "string") continue;
    const bytes = await readFile(path.join(folder, "photos", meal.photoPath)).catch(() => null);
    if (!bytes) continue;
    await store.putAt(meal.photoPath, bytes);
    photos += 1;
  }
  console.log(`Restored, with ${photos} photos. Everyone needs to log in again.`);
} catch (error) {
  console.error("Restore failed:", ((error as { cause?: Error }).cause ?? (error as Error)).message);
  process.exitCode = 1;
} finally {
  await db.$client.end();
}
