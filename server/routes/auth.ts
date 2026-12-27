import { count, eq } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { loginSchema, MAX_ACCOUNTS, registerSchema, type MeDto } from "../../shared/api.js";
import type { AppEnv } from "../context.js";
import type { DbLike } from "../db/client.js";
import { withTx } from "../db/retry.js";
import { users } from "../db/schema.js";
import { ApiError, readBody } from "../http.js";
import { allowLoginAttempt, clearLoginAttempts, LOGIN_WINDOW_MINUTES } from "../lib/login-limit.js";
import { hashPassword, spendPasswordTime, verifyPassword } from "../lib/password.js";
import { endSession, startSession, type SessionUser } from "../lib/session.js";
import { findProfile } from "../services/profile.js";

/** Vercel sets x-real-ip itself, so a client cannot choose it. */
const clientIp = (c: Context) => c.req.header("x-real-ip") ?? "local";

export async function meDto(c: Context<AppEnv>, user: SessionUser): Promise<MeDto> {
  const { db, aiAvailable } = c.var.deps;
  return { user, hasProfile: (await findProfile(db, user.id)) !== null, aiAvailable: aiAvailable() };
}

async function isOpen(db: DbLike): Promise<boolean> {
  const [row] = await db.select({ n: count() }).from(users);
  return Number(row?.n ?? 0) < MAX_ACCOUNTS;
}

const closed = () => new ApiError(403, "registration_closed", "Both accounts are taken, so registration is closed.");
const tooMany = () =>
  new ApiError(429, "too_many_tries", `Too many tries. Wait ${LOGIN_WINDOW_MINUTES} minutes, then try again.`);

export const authRoutes = new Hono<AppEnv>()
  .get("/status", async (c) => c.json({ registrationOpen: await isOpen(c.var.deps.db) }))
  .post("/register", async (c) => {
    const { db } = c.var.deps;
    const input = await readBody(c, registerSchema);
    if (!(await isOpen(db))) throw closed();
    if (!(await allowLoginAttempt(db, input.email, clientIp(c)))) throw tooMany();
    const passwordHash = await hashPassword(input.password);
    // Counted again inside the transaction, so two people cannot both take the last place.
    const id = await withTx(db, async (tx) => {
      if (!(await isOpen(tx))) throw closed();
      const [row] = await tx
        .insert(users)
        .values({ email: input.email, name: input.name, passwordHash })
        .onConflictDoNothing({ target: users.email })
        .returning({ id: users.id });
      return row?.id;
    });
    if (!id) throw new ApiError(409, "email_taken", "That email already has an account. Log in instead.");
    await startSession(c, db, id);
    return c.json(await meDto(c, { id, email: input.email, name: input.name }), 201);
  })
  .post("/login", async (c) => {
    const { db } = c.var.deps;
    const { email, password } = await readBody(c, loginSchema);
    const ip = clientIp(c);
    if (!(await allowLoginAttempt(db, email, ip))) {
      throw tooMany();
    }
    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    const ok = user ? await verifyPassword(password, user.passwordHash) : (await spendPasswordTime(password), false);
    if (!user || !ok) throw new ApiError(401, "wrong_login", "That email and password do not match.");
    await clearLoginAttempts(db, email, ip);
    await startSession(c, db, user.id);
    return c.json(await meDto(c, { id: user.id, email: user.email, name: user.name }));
  })
  .post("/logout", async (c) => {
    await endSession(c, c.var.deps.db);
    return c.json({ ok: true });
  });
