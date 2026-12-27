import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { createServer } from "node:net";
import { createDb, type Db } from "../../server/db/client.js";
import { runMigrations } from "../../server/db/migrate.js";

/**
 * A small Postgres that runs inside Node, for tests and for working without a
 * CockroachDB connection. It speaks the same protocol, but it is not CockroachDB:
 * run `npm run smoke-db` against the real cluster before trusting a change.
 */
export interface LocalDb {
  db: Db;
  url: string;
  close: () => Promise<void>;
}

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const port = typeof address === "object" && address ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });

export async function startLocalDb(dataDir?: string): Promise<LocalDb> {
  const lite = await PGlite.create(dataDir ? { dataDir } : {});
  // CockroachDB calls text "string". This lets the same migration files run here.
  await lite.exec(`do $$ begin create domain string as text; exception when duplicate_object then null; end $$`);
  const port = await freePort();
  const server = new PGLiteSocketServer({ db: lite, port, host: "127.0.0.1", maxConnections: 10 });
  await server.start();
  const url = `postgresql://postgres:postgres@127.0.0.1:${port}/postgres`;
  // One connection, because this stand-in mixes up replies when transactions overlap.
  const db = createDb(url, 1);
  await runMigrations(db);
  return {
    db,
    url,
    async close() {
      await db.$client.end();
      await server.stop();
      await lite.close();
    },
  };
}
