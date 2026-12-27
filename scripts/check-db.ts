import { createDb } from "../server/db/client.js";
import { loadEnv } from "./lib/env.js";

/** Read only. Shows which database this is and what is in it, never the address or password. */
loadEnv();
const db = createDb(process.env.DATABASE_URL ?? "", 1);
try {
  const info = await db.$client.query(`select version() as version, current_database() as db`);
  const row = info.rows[0] as { version: string; db: string };
  console.log(row.version.split(" (")[0], "| database:", row.db);
  const tables = await db.$client.query(
    `select table_schema as s, table_name as t from information_schema.tables
        where table_type = 'BASE TABLE' and table_schema not in ('pg_catalog', 'information_schema', 'crdb_internal', 'pg_extension')
        order by 1, 2`,
  );
  console.log("tables:", (tables.rows as { s: string; t: string }[]).map((r) => `${r.s}.${r.t}`).join(", ") || "none");
} catch (error) {
  const cause = (error as { cause?: Error }).cause ?? (error as Error);
  console.error("Could not reach the database:", (cause as { code?: string }).code ?? "", cause.message);
  process.exitCode = 1;
} finally {
  await db.$client.end();
}
