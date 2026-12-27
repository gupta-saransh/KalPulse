import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { createDb } from "../server/db/client.js";
import { createPhotoStore } from "../server/lib/photos.js";
import { dumpAll } from "./lib/dump.js";
import { loadEnv } from "./lib/env.js";

/** Copies every table and photo to a folder on this PC. Read only for the database. */
loadEnv();
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set in .env");
const db = createDb(process.env.DATABASE_URL, 1);
try {
  const folder = path.join("data", "backups", new Date().toISOString().slice(0, 19).replace(/:/g, "-"));
  await mkdir(folder, { recursive: true });
  const dump = await dumpAll(db);
  await writeFile(path.join(folder, "data.json"), JSON.stringify(dump));
  const store = createPhotoStore();
  let photos = 0;
  let missing = 0;
  for (const meal of dump.tables.meals ?? []) {
    if (typeof meal.photoPath !== "string") continue;
    const bytes = await store.get(meal.photoPath).catch(() => null);
    if (!bytes) {
      missing += 1;
      continue;
    }
    const file = path.join(folder, "photos", meal.photoPath);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, bytes);
    photos += 1;
  }
  for (const [name, rows] of Object.entries(dump.tables)) console.log(`${name}: ${rows.length}`);
  console.log(`photos: ${photos}${missing ? `, ${missing} could not be read` : ""}`);
  console.log(`Saved in ${folder}. It holds private data, so keep it somewhere safe.`);
} catch (error) {
  console.error("Backup failed:", ((error as { cause?: Error }).cause ?? (error as Error)).message);
  process.exitCode = 1;
} finally {
  await db.$client.end();
}
