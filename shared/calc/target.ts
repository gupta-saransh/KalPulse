import {
  ACTIVITY_FACTORS,
  KCAL_PER_KG,
  MAX_DAILY_DEFICIT_KCAL,
  MAX_WEEKLY_LOSS_FRACTION,
  MIN_HEALTHY_BMI,
  MIN_TARGET_KCAL,
} from "./constants.js";

export type SexForFormula = "male" | "female";
export type ActivityLevel = keyof typeof ACTIVITY_FACTORS;

export interface BodyInput {
  weightKg: number;
  heightCm: number;
  ageYears: number;
  sex: SexForFormula;
}

/** Mifflin-St Jeor resting energy. */
export function restingKcal({ weightKg, heightCm, ageYears, sex }: BodyInput): number {
  return 10 * weightKg + 6.25 * heightCm - 5 * ageYears + (sex === "male" ? 5 : -161);
}

export function formulaMaintenance(body: BodyInput, activity: ActivityLevel): number {
  return restingKcal(body) * ACTIVITY_FACTORS[activity];
}

export function bmi(weightKg: number, heightCm: number): number {
  const m = heightCm / 100;
  return weightKg / (m * m);
}

export type TargetLimit = "pace" | "deficit" | "floor" | "goal_reached" | "low_bmi";

export interface TargetInput {
  maintenanceKcal: number;
  weightKg: number;
  heightCm: number;
  sex: SexForFormula;
  goalWeightKg: number;
  /** Kilograms to lose per week. Zero means hold steady. */
  paceKgPerWeek: number;
  overrideKcal?: number | null;
}

export interface TargetResult {
  targetKcal: number;
  maintenanceKcal: number;
  deficitKcal: number;
  paceKgPerWeek: number;
  isOverride: boolean;
  limits: TargetLimit[];
  notes: string[];
}

const round10 = (n: number) => Math.round(n / 10) * 10;

/**
 * Daily target. Every limit that changes the result is listed in `limits`
 * with a matching plain sentence in `notes`.
 */
export function dailyTarget(input: TargetInput): TargetResult {
  const { maintenanceKcal, weightKg, heightCm, sex, goalWeightKg } = input;
  const limits: TargetLimit[] = [];
  const notes: string[] = [];
  const floor = MIN_TARGET_KCAL[sex];

  let pace = Math.max(0, input.paceKgPerWeek);
  const maxPace = weightKg * MAX_WEEKLY_LOSS_FRACTION;
  if (pace > maxPace) {
    pace = maxPace;
    limits.push("pace");
    notes.push(`Pace is held at ${maxPace.toFixed(2)} kg a week, which is 1% of your weight.`);
  }

  const tooLight = bmi(weightKg, heightCm) < MIN_HEALTHY_BMI;
  if (pace > 0 && tooLight) {
    pace = 0;
    limits.push("low_bmi");
    notes.push("Your weight is below the healthy range, so the target holds you steady.");
  } else if (pace > 0 && weightKg <= goalWeightKg) {
    pace = 0;
    limits.push("goal_reached");
    notes.push("You are at your goal weight, so the target holds you steady.");
  }

  let deficit = (pace * KCAL_PER_KG) / 7;
  const isOverride = input.overrideKcal != null;
  if (isOverride) deficit = maintenanceKcal - (input.overrideKcal as number);

  const maxDeficit = tooLight ? 0 : MAX_DAILY_DEFICIT_KCAL;
  if (deficit > maxDeficit) {
    deficit = maxDeficit;
    limits.push("deficit");
    notes.push(
      tooLight
        ? "No deficit is applied below the healthy weight range."
        : `The daily gap is held at ${MAX_DAILY_DEFICIT_KCAL} kcal below maintenance.`,
    );
  }

  let target = round10(maintenanceKcal - deficit);
  if (target < floor) {
    target = floor;
    limits.push("floor");
    notes.push(`The target never goes below ${floor.toLocaleString("en-IN")} kcal.`);
  }

  const applied = maintenanceKcal - target;
  return {
    targetKcal: target,
    maintenanceKcal: Math.round(maintenanceKcal),
    deficitKcal: Math.round(applied),
    paceKgPerWeek: Math.max(0, (applied * 7) / KCAL_PER_KG),
    isOverride,
    limits,
    notes,
  };
}
