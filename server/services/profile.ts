import { asc, eq } from "drizzle-orm";
import type { ProfileDto } from "../../shared/api.js";
import { bmi, dailyTarget, formulaMaintenance, type TargetResult } from "../../shared/calc/target.js";
import { dailyWeights, weightTrend, type WeighIn } from "../../shared/calc/trend.js";
import { ageOn, localDateOf, type LocalDate } from "../../shared/dates.js";
import type { DbLike } from "../db/client.js";
import { profiles, weights } from "../db/schema.js";
import { ApiError } from "../http.js";

export type ProfileRow = typeof profiles.$inferSelect;

export async function findProfile(db: DbLike, userId: string): Promise<ProfileRow | null> {
  const [row] = await db.select().from(profiles).where(eq(profiles.userId, userId)).limit(1);
  return row ?? null;
}

export async function requireProfile(db: DbLike, userId: string): Promise<ProfileRow> {
  const row = await findProfile(db, userId);
  if (!row) throw new ApiError(409, "profile_missing", "Set up your profile first.");
  return row;
}

export const todayFor = (profile: { timeZone: string }): LocalDate => localDateOf(new Date(), profile.timeZone);

export async function loadWeighIns(db: DbLike, userId: string): Promise<WeighIn[]> {
  return db
    .select({ date: weights.localDate, weightKg: weights.weightKg })
    .from(weights)
    .where(eq(weights.userId, userId))
    .orderBy(asc(weights.measuredAt));
}

/** The 7-day trend on a date. Before the first weigh-in, the first one is used. */
export function weightOn(weighIns: WeighIn[], date: LocalDate): number {
  const trend = weightTrend(weighIns.filter((w) => w.date <= date)).at(-1);
  const value = trend?.trendKg ?? dailyWeights(weighIns)[0]?.weightKg;
  if (value == null) throw new ApiError(409, "profile_missing", "Add your weight first.");
  return value;
}

export function formulaKcalOn(profile: ProfileRow, weightKg: number, date: LocalDate): number {
  return formulaMaintenance(
    {
      weightKg,
      heightCm: profile.heightCm,
      ageYears: ageOn(profile.birthDate, date),
      sex: profile.sexForFormula,
    },
    profile.activityLevel,
  );
}

/** Depends on the profile and the weight trend only, never on what was eaten. */
export function targetOn(profile: ProfileRow, weighIns: WeighIn[], date: LocalDate): TargetResult {
  const weightKg = weightOn(weighIns, date);
  return dailyTarget({
    maintenanceKcal: profile.acceptedMaintenanceKcal ?? formulaKcalOn(profile, weightKg, date),
    weightKg,
    heightCm: profile.heightCm,
    sex: profile.sexForFormula,
    goalWeightKg: profile.goalWeightKg,
    paceKgPerWeek: profile.targetPaceKgPerWeek,
    overrideKcal: profile.calorieTargetOverride,
  });
}

export async function profileDto(db: DbLike, profile: ProfileRow): Promise<ProfileDto> {
  const today = todayFor(profile);
  const weighIns = await loadWeighIns(db, profile.userId);
  const weightKg = weightOn(weighIns, today);
  return {
    profile: {
      heightCm: profile.heightCm,
      birthDate: profile.birthDate,
      sexForFormula: profile.sexForFormula,
      activityLevel: profile.activityLevel,
      goalWeightKg: profile.goalWeightKg,
      targetPaceKgPerWeek: profile.targetPaceKgPerWeek,
      calorieTargetOverride: profile.calorieTargetOverride,
      timeZone: profile.timeZone,
      acceptedMaintenanceKcal: profile.acceptedMaintenanceKcal,
    },
    weightKg,
    bmi: bmi(weightKg, profile.heightCm),
    target: targetOn(profile, weighIns, today),
    formulaMaintenanceKcal: Math.round(formulaKcalOn(profile, weightKg, today)),
  };
}
