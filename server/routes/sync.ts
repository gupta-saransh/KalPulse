import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { Hono } from "hono";
import { syncSchema, tokenInputSchema, type SyncTokenDto } from "../../shared/api.js";
import { addDays, localDateOf } from "../../shared/dates.js";
import type { AppEnv } from "../context.js";
import type { DbLike } from "../db/client.js";
import { withTx } from "../db/retry.js";
import { dailyActivity, syncTokens, workouts } from "../db/schema.js";
import { ApiError, readBody } from "../http.js";
import { hashToken, newToken } from "../lib/tokens.js";

type SyncBody = ReturnType<typeof syncSchema.parse>;

/** A locked phone can report zero for a day it cannot read, so a real number beats zero. */
const better = (a: number | null, b: number | null) => (a || b) ?? a ?? b;

/** One row per date. A payload with the same date twice must not fail. */
function mergeDays(body: SyncBody) {
  const latest = addDays(localDateOf(new Date(), body.time_zone), 0);
  const byDate = new Map<string, { steps: number | null; activeKcal: number | null }>();
  for (const day of body.days) {
    if (day.date > latest) continue;
    const old = byDate.get(day.date);
    const steps = day.steps === null ? null : Math.round(day.steps);
    byDate.set(day.date, {
      steps: better(steps, old?.steps ?? null),
      activeKcal: better(day.active_kcal, old?.activeKcal ?? null),
    });
  }
  return [...byDate]
    .filter(([, v]) => v.steps !== null || v.activeKcal !== null)
    .map(([localDate, v]) => ({ localDate, ...v }));
}

function mergeWorkouts(body: SyncBody) {
  const byKey = new Map<string, { startedAt: Date; type: string; durationMin: number | null; activeKcal: number | null }>();
  for (const w of body.workouts) {
    const startedAt = new Date(w.started_at);
    if (startedAt.getTime() > Date.now() + 3_600_000) continue;
    const key = `${startedAt.getTime()}|${w.type}`;
    const old = byKey.get(key);
    byKey.set(key, {
      startedAt,
      type: w.type,
      durationMin: better(w.duration_min, old?.durationMin ?? null),
      activeKcal: better(w.active_kcal, old?.activeKcal ?? null),
    });
  }
  return [...byKey.values()];
}

/** Bearer token only. This route never reads the login cookie. */
export const healthSyncRoutes = new Hono<AppEnv>().post("/sync", async (c) => {
  const { db } = c.var.deps;
  const token = /^Bearer\s+(\S+)$/i.exec(c.req.header("authorization") ?? "")?.[1];
  const [owner] = token
    ? await db
        .select({ id: syncTokens.id, userId: syncTokens.userId })
        .from(syncTokens)
        .where(and(eq(syncTokens.tokenHash, hashToken(token)), isNull(syncTokens.revokedAt)))
        .limit(1)
    : [];
  if (!owner) throw new ApiError(401, "bad_token", "This sync token does not work. Make a new one in Settings.");

  const body = await readBody(c, syncSchema);
  const days = mergeDays(body);
  const sessions = mergeWorkouts(body);
  const { userId } = owner;

  await withTx(db, async (tx) => {
    if (days.length > 0) {
      await tx
        .insert(dailyActivity)
        .values(days.map((d) => ({ ...d, userId, source: "shortcut" as const })))
        .onConflictDoUpdate({
          target: [dailyActivity.userId, dailyActivity.localDate],
          set: {
            steps: sql`coalesce(nullif(excluded.steps, 0), ${dailyActivity.steps}, excluded.steps)`,
            activeKcal: sql`coalesce(nullif(excluded.active_kcal, 0), ${dailyActivity.activeKcal}, excluded.active_kcal)`,
            updatedAt: sql`now()`,
          },
          setWhere: eq(dailyActivity.source, "shortcut"),
        });
    }
    if (sessions.length > 0) {
      await tx
        .insert(workouts)
        .values(
          sessions.map((w) => ({
            ...w,
            userId,
            localDate: localDateOf(w.startedAt, body.time_zone),
            source: "shortcut" as const,
          })),
        )
        .onConflictDoUpdate({
          target: [workouts.userId, workouts.startedAt, workouts.type],
          set: {
            durationMin: sql`coalesce(nullif(excluded.duration_min, 0), ${workouts.durationMin}, excluded.duration_min)`,
            activeKcal: sql`coalesce(nullif(excluded.active_kcal, 0), ${workouts.activeKcal}, excluded.active_kcal)`,
            updatedAt: sql`now()`,
          },
          setWhere: eq(workouts.source, "shortcut"),
        });
    }
    await tx.update(syncTokens).set({ lastUsedAt: new Date() }).where(eq(syncTokens.id, owner.id));
  });
  return c.json({ ok: true, days: days.length, workouts: sessions.length });
});

async function activeToken(db: DbLike, userId: string): Promise<SyncTokenDto> {
  const [row] = await db
    .select()
    .from(syncTokens)
    .where(and(eq(syncTokens.userId, userId), isNull(syncTokens.revokedAt)))
    .orderBy(desc(syncTokens.createdAt))
    .limit(1);
  return {
    active: row
      ? {
          id: row.id,
          label: row.label,
          createdAt: row.createdAt.toISOString(),
          lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
        }
      : null,
  };
}

/** One token per person. A new one switches the old one off. */
export const syncTokenRoutes = new Hono<AppEnv>()
  .get("/", async (c) => c.json(await activeToken(c.var.deps.db, c.var.user.id)))
  .post("/", async (c) => {
    const { db } = c.var.deps;
    const userId = c.var.user.id;
    const { label } = await readBody(c, tokenInputSchema);
    const token = newToken("kp_");
    await withTx(db, async (tx) => {
      await tx
        .update(syncTokens)
        .set({ revokedAt: new Date() })
        .where(and(eq(syncTokens.userId, userId), isNull(syncTokens.revokedAt)));
      await tx.insert(syncTokens).values({ userId, label, tokenHash: hashToken(token) });
    });
    return c.json({ ...(await activeToken(db, userId)), token }, 201);
  })
  .delete("/", async (c) => {
    const { db } = c.var.deps;
    await db
      .update(syncTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(syncTokens.userId, c.var.user.id), isNull(syncTokens.revokedAt)));
    return c.json(await activeToken(db, c.var.user.id));
  });
