import { and, asc, eq, gt, sql } from "drizzle-orm";
import { Hono } from "hono";
import {
  activityInputSchema,
  dayStatusSchema,
  localDateSchema,
  type DayDto,
  type WorkoutDto,
} from "../../shared/api.js";
import { sumMacros } from "../../shared/calc/nutrition.js";
import { streak } from "../../shared/calc/streak.js";
import { localTimeOf } from "../../shared/dates.js";
import type { AppEnv } from "../context.js";
import type { DbLike } from "../db/client.js";
import { dailyActivity, dayStatus, meals, workouts } from "../db/schema.js";
import { badInput, parse, readBody } from "../http.js";
import { DRAFT_HOURS } from "../services/cleanup.js";
import { loadMeals } from "../services/meals.js";
import { loadWeighIns, requireProfile, targetOn, todayFor, type ProfileRow } from "../services/profile.js";

export function workoutDto(row: typeof workouts.$inferSelect, timeZone: string): WorkoutDto {
  return {
    id: row.id,
    startedAt: row.startedAt.toISOString(),
    localDate: row.localDate,
    localTime: localTimeOf(row.startedAt, timeZone),
    type: row.type,
    durationMin: row.durationMin,
    activeKcal: row.activeKcal,
    source: row.source,
  };
}

async function dayDto(db: DbLike, profile: ProfileRow, asked: string): Promise<DayDto> {
  const userId = profile.userId;
  const today = todayFor(profile);
  const date = asked === "today" ? today : parse(localDateSchema, asked);
  if (date > today) throw badInput("That day has not started yet.");
  const draftsSince = new Date(Date.now() - DRAFT_HOURS * 3_600_000);

  const [saved, drafts, activity, sessions, status, logged, weighIns] = await Promise.all([
    loadMeals(db, userId, profile.timeZone, and(eq(meals.localDate, date), eq(meals.status, "confirmed"))),
    date === today
      ? loadMeals(db, userId, profile.timeZone, and(eq(meals.status, "draft"), gt(meals.createdAt, draftsSince)))
      : [],
    db
      .select()
      .from(dailyActivity)
      .where(and(eq(dailyActivity.userId, userId), eq(dailyActivity.localDate, date)))
      .limit(1),
    db
      .select()
      .from(workouts)
      .where(and(eq(workouts.userId, userId), eq(workouts.localDate, date)))
      .orderBy(asc(workouts.startedAt)),
    db
      .select({ isComplete: dayStatus.isComplete })
      .from(dayStatus)
      .where(and(eq(dayStatus.userId, userId), eq(dayStatus.localDate, date)))
      .limit(1),
    db
      .selectDistinct({ date: meals.localDate })
      .from(meals)
      .where(and(eq(meals.userId, userId), eq(meals.status, "confirmed"))),
    loadWeighIns(db, userId),
  ]);

  const act = activity[0];
  return {
    timeZone: profile.timeZone,
    date,
    today,
    meals: saved,
    drafts,
    totals: sumMacros(saved.map((m) => m.totals)),
    target: targetOn(profile, weighIns, date),
    activity: act ? { steps: act.steps, activeKcal: act.activeKcal, source: act.source } : null,
    workouts: sessions.map((w) => workoutDto(w, profile.timeZone)),
    weightKg: weighIns.findLast((w) => w.date === date)?.weightKg ?? null,
    isComplete: status[0]?.isComplete ?? false,
    streak: streak(
      logged.map((l) => l.date),
      today,
    ),
  };
}

export const dayRoutes = new Hono<AppEnv>()
  .get("/:date", async (c) => {
    const { db } = c.var.deps;
    return c.json(await dayDto(db, await requireProfile(db, c.var.user.id), c.req.param("date")));
  })
  .put("/:date/status", async (c) => {
    const { db } = c.var.deps;
    const userId = c.var.user.id;
    const localDate = parse(localDateSchema, c.req.param("date"));
    const { isComplete } = await readBody(c, dayStatusSchema);
    const profile = await requireProfile(db, userId);
    if (localDate > todayFor(profile)) throw badInput("That day has not started yet.");
    if (isComplete) {
      const [any] = await db
        .select({ id: meals.id })
        .from(meals)
        .where(and(eq(meals.userId, userId), eq(meals.localDate, localDate), eq(meals.status, "confirmed")))
        .limit(1);
      if (!any) throw badInput("Log at least one meal before marking the day complete.");
    }
    await db
      .insert(dayStatus)
      .values({ userId, localDate, isComplete })
      .onConflictDoUpdate({
        target: [dayStatus.userId, dayStatus.localDate],
        set: { isComplete, updatedAt: sql`now()` },
      });
    return c.json(await dayDto(db, profile, localDate));
  })
  /** Typed numbers win over synced ones. Clearing both lets the phone fill the day again. */
  .put("/:date/activity", async (c) => {
    const { db } = c.var.deps;
    const userId = c.var.user.id;
    const localDate = parse(localDateSchema, c.req.param("date"));
    const input = await readBody(c, activityInputSchema);
    const profile = await requireProfile(db, userId);
    if (localDate > todayFor(profile)) throw badInput("That day has not started yet.");
    if (input.steps === null && input.activeKcal === null) {
      await db
        .delete(dailyActivity)
        .where(and(eq(dailyActivity.userId, userId), eq(dailyActivity.localDate, localDate)));
    } else {
      await db
        .insert(dailyActivity)
        .values({ userId, localDate, ...input, source: "manual" })
        .onConflictDoUpdate({
          target: [dailyActivity.userId, dailyActivity.localDate],
          set: { ...input, source: "manual", updatedAt: sql`now()` },
        });
    }
    return c.json(await dayDto(db, profile, localDate));
  });
