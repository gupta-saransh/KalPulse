import { drizzle, type NodeCockroachDatabase } from "drizzle-orm/cockroach";
import pg from "pg";

export type Db = NodeCockroachDatabase & { $client: pg.Pool };
/** Works for the pool and for a transaction. */
export type DbLike = Pick<Db, "select" | "selectDistinct" | "insert" | "update" | "delete" | "execute">;

export function createDb(connectionString: string, max = 3): Db {
  const pool = new pg.Pool({
    connectionString,
    max,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
  });
  // An idle connection can be dropped by the server. The pool opens a new one.
  pool.on("error", (error) => console.error("Idle database connection closed:", error.message));
  return drizzle({ client: pool });
}

let shared: Db | undefined;

/** One small pool per function instance, reused between requests. */
export function getDb(): Db {
  if (!shared) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    shared = createDb(url);
  }
  return shared;
}
