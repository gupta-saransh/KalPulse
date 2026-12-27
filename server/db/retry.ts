import type { Db } from "./client.js";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

const SERIALIZATION_FAILURE = "40001";
const MAX_ATTEMPTS = 5;

/** Drizzle wraps driver errors, so the code can sit on a nested cause. */
export function isSerializationFailure(error: unknown): boolean {
  for (let e = error, depth = 0; e && depth < 5; depth++) {
    if (typeof e !== "object") return false;
    if ((e as { code?: unknown }).code === SERIALIZATION_FAILURE) return true;
    e = (e as { cause?: unknown }).cause;
  }
  return false;
}

/**
 * Runs a transaction and retries it when CockroachDB reports a conflict.
 * `work` may run more than once, so it must only touch the database.
 */
export async function withTx<T>(db: Db, work: (tx: Tx) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await db.transaction(work);
    } catch (error) {
      if (attempt >= MAX_ATTEMPTS || !isSerializationFailure(error)) throw error;
      const wait = 2 ** attempt * 15 * (0.5 + Math.random());
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
}
