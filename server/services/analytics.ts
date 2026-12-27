import { and, eq, gte, isNotNull, lte, sql } from "drizzle-orm";
import type { AnalyticsDto, WeekSummary } from "../../shared/api.js";
import { aiAccuracy, type Accuracy } from "../../shared/calc/accuracy.js";
import { correctedMaintenance, type CorrectedResult, type IntakeDay } from "../../shared/calc/corrected.js";
import { onTrackVerdict } from "../../shared/calc/verdict.js";
import { dailyWeights, weightTrend, type WeighIn } from "../../shared/calc/trend.js";
import { addDays, dateRange, weekStart, type LocalDate } from "../../shared/dates.js";
import type { DbLike } from "../db/client.js";
import { dailyActivity, dayStatus, mealItems, meals, workouts } from "../db/schema.js";
import { formulaKcalOn, loadWeighIns, targetOn, todayFor, weightOn, type ProfileRow } from "./profile.js";

interface DayIntake extends IntakeDay {
  proteinG: number;
}

/** One row for each day that has a saved meal. */
async function loadIntake(db: DbLike, userId: string, from: LocalDate, to: LocalDate): Promise<DayIntake[]> {
  const [totals, complete] = await Promise.all([
    db
      .select({
        date: meals.localDate,
        kcal: sql<number>`coalesce(sum(${mealItems.kcal}), 0)`.mapWith(Number),
        proteinG: sql<number>`coalesce(sum(${mealItems.proteinG}), 0)`.mapWith(Number),
      })
      .from(meals)
      .innerJoin(mealItems, eq(mealItems.mealId, meals.id))
      .where(
        and(
          eq(meals.userId, userId),
          eq(meals.status, "confirmed"),
          gte(meals.localDate, from),
          lte(meals.localDate, to),
        ),
      )
      .groupBy(meals.localDate),
    db
      .select({ date: dayStatus.localDate })
      .from(dayStatus)
      .where(
        and(
          eq(dayStatus.userId, userId),
          eq(dayStatus.isComplete, true),
          gte(dayStatus.localDate, from),
          lte(dayStatus.localDate, to),
        ),
      ),
  ]);
  const done = new Set(complete.map((d) => d.date));
  return totals.map((t) => ({ ...t, isComplete: done.has(t.date) }));
}

/** Three 21-day windows, the oldest ending two weeks ago. */
const CORRECTED_LOOKBACK_DAYS = 35;

export async function correctedFor(db: DbLike, profile: ProfileRow, known?: WeighIn[]): Promise<CorrectedResult> {
  const today = todayFor(profile);
  const [weighIns, intake] = await Promise.all([
    known ?? loadWeighIns(db, profile.userId),
    loadIntake(db, profile.userId, addDays(today, -CORRECTED_LOOKBACK_DAYS), today),
  ]);
  return correctedMaintenance(intake, weighIns, formulaKcalOn(profile, weightOn(weighIns, today), today), today);
}

/** The AI's first total for each meal against the total that was saved. */
async function accuracyFor(db: DbLike, userId: string, from: LocalDate): Promise<Accuracy | null> {
  const rows = await db
    .select({
      id: meals.id,
      raw: meals.aiRawJson,
      finalKcal: sql<number>`coalesce(sum(${mealItems.kcal}), 0)`.mapWith(Number),
    })
    .from(meals)
    .innerJoin(mealItems, eq(mealItems.mealId, meals.id))
    .where(
      and(
        eq(meals.userId, userId),
        eq(meals.status, "confirmed"),
        isNotNull(meals.aiRawJson),
        gte(meals.localDate, from),
      ),
    )
    .groupBy(meals.id, meals.aiRawJson);
  return aiAccuracy(
    rows.flatMap((r) => {
      const items = (r.raw as { items?: { kcal?: unknown }[] } | null)?.items;
      if (!Array.isArray(items) || items.length === 0) return [];
      return [{ aiKcal: items.reduce((a, i) => a + (Number(i.kcal) || 0), 0), finalKcal: r.finalKcal }];
    }),
  );
}

const mean = (values: number[]): number | null =>
  values.length === 0 ? null : values.reduce((a, b) => a + b, 0) / values.length;
const rounded = (value: number | null) => (value === null ? null : Math.round(value));

export async function analyticsFor(db: DbLike, profile: ProfileRow, days: number): Promise<AnalyticsDto> {
  const userId = profile.userId;
  const today = todayFor(profile);
  const from = addDays(today, -(days - 1));
  // Whole weeks, so the first weekly average is not cut short.
  const weeksFrom = weekStart(from);

  const [weighIns, intake, activity, sessions, accuracy] = await Promise.all([
    loadWeighIns(db, userId),
    loadIntake(db, userId, weeksFrom, today),
    db
      .select({ date: dailyActivity.localDate, steps: dailyActivity.steps })
      .from(dailyActivity)
      .where(
        and(
          eq(dailyActivity.userId, userId),
          gte(dailyActivity.localDate, weeksFrom),
          lte(dailyActivity.localDate, today),
        ),
      ),
    db
      .select({ date: workouts.localDate, durationMin: workouts.durationMin })
      .from(workouts)
      .where(and(eq(workouts.userId, userId), gte(workouts.localDate, weeksFrom), lte(workouts.localDate, today))),
    accuracyFor(db, userId, from),
  ]);

  const intakeBy = new Map(intake.map((d) => [d.date, d]));
  const stepsBy = new Map(activity.map((a) => [a.date, a.steps]));

  const weeks: WeekSummary[] = [];
  for (let start = weeksFrom; start <= today; start = addDays(start, 7)) {
    const end = addDays(start, 6);
    const inWeek = (d: { date: LocalDate }) => d.date >= start && d.date <= end;
    // Today is still open, so it would drag the average down.
    const eaten = intake.filter((d) => inWeek(d) && (d.date < today || d.isComplete));
    const steps = activity.filter(inWeek).flatMap((a) => (a.steps === null ? [] : [a.steps]));
    const training = sessions.filter(inWeek);
    weeks.push({
      weekStart: start,
      daysLogged: intake.filter(inWeek).length,
      averageKcal: rounded(mean(eaten.map((d) => d.kcal))),
      averageProteinG: rounded(mean(eaten.map((d) => d.proteinG))),
      averageSteps: rounded(mean(steps)),
      workouts: training.length,
      workoutMinutes: Math.round(training.reduce((a, w) => a + (w.durationMin ?? 0), 0)),
    });
  }

  const target = targetOn(profile, weighIns, today);
  return {
    from,
    to: today,
    goalWeightKg: profile.goalWeightKg,
    target,
    weighIns: dailyWeights(weighIns).filter((w) => w.date >= from),
    trend: weightTrend(weighIns).filter((p) => p.date >= from),
    days: dateRange(from, today).map((date) => {
      const day = intakeBy.get(date);
      return {
        date,
        kcal: day ? Math.round(day.kcal) : null,
        steps: stepsBy.get(date) ?? null,
        isComplete: day?.isComplete ?? false,
      };
    }),
    weeks,
    // The plan after safety limits, so the verdict never asks for more than the target allows.
    verdict: onTrackVerdict(weighIns, Math.min(profile.targetPaceKgPerWeek, target.paceKgPerWeek), today),
    corrected: await correctedFor(db, profile, weighIns),
    acceptedMaintenanceKcal: profile.acceptedMaintenanceKcal,
    formulaMaintenanceKcal: Math.round(formulaKcalOn(profile, weightOn(weighIns, today), today)),
    accuracy,
  };
}
