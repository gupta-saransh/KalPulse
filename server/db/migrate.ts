import { sql } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import type { Db } from "./client.js";

const ALREADY_EXISTS = new Set(["42P07", "42710", "42P06", "42701"]);

const errorCode = (error: unknown) =>
  (error as { cause?: { code?: string } }).cause?.code ?? (error as { code?: string }).code ?? "";

/**
 * CockroachDB commits each schema change on its own, so a migration that is
 * cut off leaves the early steps in place. This runs one step at a time, skips
 * what is already there and records the migration last, so it can be run again.
 */
export async function runMigrations(db: Db, onStep?: (text: string) => void): Promise<number> {
  await db.execute(sql`create schema if not exists drizzle`);
  await db.execute(sql`create table if not exists drizzle.__drizzle_migrations (
    id int generated always as identity,
    hash text not null,
    created_at bigint,
    name text,
    applied_at timestamp with time zone default now()
  )`);
  const applied = await db.$client.query<{ hash: string }>("select hash from drizzle.__drizzle_migrations");
  const done = new Set(applied.rows.map((r) => r.hash));
  const waiting = readMigrationFiles({ migrationsFolder: "drizzle" }).filter((m) => !done.has(m.hash));

  for (const migration of waiting) {
    for (const [i, statement] of migration.sql.entries()) {
      const started = Date.now();
      let result = "done";
      try {
        await db.execute(sql.raw(statement));
      } catch (error) {
        if (!ALREADY_EXISTS.has(errorCode(error))) throw error;
        result = "already there";
      }
      onStep?.(`${i + 1}/${migration.sql.length} ${result} (${Date.now() - started} ms)`);
    }
    await db.execute(
      sql`insert into drizzle.__drizzle_migrations (hash, created_at, name)
          values (${migration.hash}, ${migration.folderMillis}, ${migration.name})`,
    );
  }
  return waiting.length;
}
