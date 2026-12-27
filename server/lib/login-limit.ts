import { and, count, eq, gt, inArray, lt } from "drizzle-orm";
import type { DbLike } from "../db/client.js";
import { loginAttempts } from "../db/schema.js";
import { hashToken } from "./tokens.js";

export const LOGIN_WINDOW_MINUTES = 15;
export const LOGIN_LIMITS = { emailAndIp: 5, ip: 20, email: 30 } as const;

function buckets(email: string, ip: string) {
  // Hashed, so the table does not collect emails and addresses.
  return {
    emailAndIp: hashToken(`both:${email}:${ip}`),
    ip: hashToken(`ip:${ip}`),
    email: hashToken(`email:${email}`),
  };
}

/**
 * Records this attempt first and then counts, so parallel guesses
 * cannot slip through together. Returns false when over the limit.
 */
export async function allowLoginAttempt(db: DbLike, email: string, ip: string): Promise<boolean> {
  const b = buckets(email, ip);
  const since = new Date(Date.now() - LOGIN_WINDOW_MINUTES * 60_000);
  await db.delete(loginAttempts).where(lt(loginAttempts.attemptedAt, since));
  await db.insert(loginAttempts).values(Object.values(b).map((bucket) => ({ bucket })));
  const rows = await db
    .select({ bucket: loginAttempts.bucket, n: count() })
    .from(loginAttempts)
    .where(and(inArray(loginAttempts.bucket, Object.values(b)), gt(loginAttempts.attemptedAt, since)))
    .groupBy(loginAttempts.bucket);
  const seen = (bucket: string) => Number(rows.find((r) => r.bucket === bucket)?.n ?? 0);
  return (
    seen(b.emailAndIp) <= LOGIN_LIMITS.emailAndIp &&
    seen(b.ip) <= LOGIN_LIMITS.ip &&
    seen(b.email) <= LOGIN_LIMITS.email
  );
}

/** A correct password clears the count for this person on this connection. */
export async function clearLoginAttempts(db: DbLike, email: string, ip: string): Promise<void> {
  await db.delete(loginAttempts).where(eq(loginAttempts.bucket, buckets(email, ip).emailAndIp));
}
