import { and, count, desc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { weightInputSchema, type WeightsDto } from "../../shared/api.js";
import { weightTrend } from "../../shared/calc/trend.js";
import { localDateOf } from "../../shared/dates.js";
import type { AppEnv } from "../context.js";
import type { DbLike } from "../db/client.js";
import { withTx } from "../db/retry.js";
import { weights } from "../db/schema.js";
import { ApiError, badInput, idParam, notFound, readBody } from "../http.js";
import { requireProfile, todayFor, type ProfileRow } from "../services/profile.js";

async function weightsDto(db: DbLike, profile: ProfileRow): Promise<WeightsDto> {
  const rows = await db
    .select()
    .from(weights)
    .where(eq(weights.userId, profile.userId))
    .orderBy(desc(weights.measuredAt));
  return {
    weights: rows.map((r) => ({
      id: r.id,
      measuredAt: r.measuredAt.toISOString(),
      localDate: r.localDate,
      weightKg: r.weightKg,
    })),
    trend: weightTrend(rows.map((r) => ({ date: r.localDate, weightKg: r.weightKg }))),
    goalWeightKg: profile.goalWeightKg,
    heightCm: profile.heightCm,
  };
}

export const weightRoutes = new Hono<AppEnv>()
  .get("/", async (c) => {
    const { db } = c.var.deps;
    return c.json(await weightsDto(db, await requireProfile(db, c.var.user.id)));
  })
  .post("/", async (c) => {
    const { db } = c.var.deps;
    const input = await readBody(c, weightInputSchema);
    const profile = await requireProfile(db, c.var.user.id);
    const measuredAt = new Date(input.measuredAt);
    const localDate = localDateOf(measuredAt, profile.timeZone);
    if (localDate > todayFor(profile)) throw badInput("That day has not started yet.");
    await db.insert(weights).values({ userId: profile.userId, measuredAt, localDate, weightKg: input.weightKg });
    return c.json(await weightsDto(db, profile), 201);
  })
  .put("/:id", async (c) => {
    const { db } = c.var.deps;
    const input = await readBody(c, weightInputSchema);
    const profile = await requireProfile(db, c.var.user.id);
    const measuredAt = new Date(input.measuredAt);
    const localDate = localDateOf(measuredAt, profile.timeZone);
    if (localDate > todayFor(profile)) throw badInput("That day has not started yet.");
    const rows = await db
      .update(weights)
      .set({ measuredAt, localDate, weightKg: input.weightKg })
      .where(and(eq(weights.id, idParam(c)), eq(weights.userId, profile.userId)))
      .returning({ id: weights.id });
    if (rows.length === 0) throw notFound();
    return c.json(await weightsDto(db, profile));
  })
  .delete("/:id", async (c) => {
    const { db } = c.var.deps;
    const id = idParam(c);
    const profile = await requireProfile(db, c.var.user.id);
    await withTx(db, async (tx) => {
      const rows = await tx
        .delete(weights)
        .where(and(eq(weights.id, id), eq(weights.userId, profile.userId)))
        .returning({ id: weights.id });
      if (rows.length === 0) throw notFound();
      const [left] = await tx.select({ n: count() }).from(weights).where(eq(weights.userId, profile.userId));
      if (Number(left?.n ?? 0) === 0) {
        throw new ApiError(409, "last_weight", "Your target needs at least one weigh-in. Edit this one instead.");
      }
    });
    return c.json(await weightsDto(db, profile));
  });
