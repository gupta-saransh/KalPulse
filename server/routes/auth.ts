import { eq } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { loginSchema, type MeDto } from "../../shared/api.js";
import type { AppEnv } from "../context.js";
import { users } from "../db/schema.js";
import { ApiError, readBody } from "../http.js";
import { allowLoginAttempt, clearLoginAttempts, LOGIN_WINDOW_MINUTES } from "../lib/login-limit.js";
import { spendPasswordTime, verifyPassword } from "../lib/password.js";
import { endSession, startSession, type SessionUser } from "../lib/session.js";
import { findProfile } from "../services/profile.js";

/** Vercel sets x-real-ip itself, so a client cannot choose it. */
const clientIp = (c: Context) => c.req.header("x-real-ip") ?? "local";

export async function meDto(c: Context<AppEnv>, user: SessionUser): Promise<MeDto> {
  const { db, aiAvailable } = c.var.deps;
  return { user, hasProfile: (await findProfile(db, user.id)) !== null, aiAvailable: aiAvailable() };
}

/** There is no sign-up route on purpose. Accounts come from scripts/create-user.ts. */
export const authRoutes = new Hono<AppEnv>()
  .post("/login", async (c) => {
    const { db } = c.var.deps;
    const { email, password } = await readBody(c, loginSchema);
    const ip = clientIp(c);
    if (!(await allowLoginAttempt(db, email, ip))) {
      throw new ApiError(429, "too_many_tries", `Too many tries. Wait ${LOGIN_WINDOW_MINUTES} minutes, then try again.`);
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
