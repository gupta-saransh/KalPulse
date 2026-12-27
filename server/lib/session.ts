import { and, eq, gt } from "drizzle-orm";
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { DbLike } from "../db/client.js";
import { sessions, users } from "../db/schema.js";
import { hashToken, newToken } from "./tokens.js";

const DAY_MS = 86_400_000;
export const SESSION_DAYS = 90;

const secure = () => process.env.NODE_ENV === "production" || Boolean(process.env.VERCEL);
/** The __Host- prefix makes the browser insist on HTTPS and this exact host. */
const cookieName = () => (secure() ? "__Host-kalpulse" : "kalpulse");

function writeCookie(c: Context, token: string) {
  setCookie(c, cookieName(), token, {
    httpOnly: true,
    secure: secure(),
    sameSite: "Lax",
    path: "/",
    maxAge: SESSION_DAYS * 24 * 60 * 60,
  });
}

export async function startSession(c: Context, db: DbLike, userId: string): Promise<void> {
  const token = newToken();
  await db.insert(sessions).values({
    userId,
    tokenHash: hashToken(token),
    expiresAt: new Date(Date.now() + SESSION_DAYS * DAY_MS),
  });
  writeCookie(c, token);
}

export interface SessionUser {
  id: string;
  email: string;
  name: string;
}

/** Finds the user for this request and renews the session at most once a day. */
export async function readSession(c: Context, db: DbLike): Promise<SessionUser | null> {
  const token = getCookie(c, cookieName());
  if (!token) return null;
  const now = new Date();
  const [row] = await db
    .select({
      sessionId: sessions.id,
      lastSeenAt: sessions.lastSeenAt,
      id: users.id,
      email: users.email,
      name: users.name,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, now)))
    .limit(1);
  if (!row) return null;

  if (now.getTime() - row.lastSeenAt.getTime() > DAY_MS) {
    await db
      .update(sessions)
      .set({ lastSeenAt: now, expiresAt: new Date(now.getTime() + SESSION_DAYS * DAY_MS) })
      .where(eq(sessions.id, row.sessionId));
    writeCookie(c, token);
  }
  return { id: row.id, email: row.email, name: row.name };
}

export async function endSession(c: Context, db: DbLike): Promise<void> {
  const token = getCookie(c, cookieName());
  if (token) await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
  deleteCookie(c, cookieName(), { path: "/", secure: secure() });
}
