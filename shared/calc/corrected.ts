import {
  CORRECTED_MAX_WEIGH_IN_GAP_DAYS,
  CORRECTED_MIN_COMPLETE_FRACTION,
  CORRECTED_MIN_DAYS,
  CORRECTED_MIN_WEIGH_INS,
  CORRECTED_PLAUSIBLE_RANGE,
  KCAL_PER_KG,
} from "./constants.js";
import { addDays, daysBetween, type LocalDate } from "../dates.js";
import { dailyWeights, trendSlope, weightTrend, type WeighIn } from "./trend.js";

export interface IntakeDay {
  date: LocalDate;
  kcal: number;
  isComplete: boolean;
}

export type CorrectedResult =
  | { status: "ready"; kcal: number; windows: number }
  | { status: "not_enough_data"; reason: string }
  | { status: "implausible"; reason: string };

type WindowResult = { ok: true; kcal: number } | { ok: false; implausible: boolean; reason: string };

/** Estimate from one 21-day window that ends on `end`. */
function windowEstimate(
  intake: IntakeDay[],
  weighIns: WeighIn[],
  formulaKcal: number,
  end: LocalDate,
): WindowResult {
  const from = addDays(end, -(CORRECTED_MIN_DAYS - 1));
  const complete = intake.filter((d) => d.date >= from && d.date <= end && d.isComplete);
  const need = Math.ceil(CORRECTED_MIN_DAYS * CORRECTED_MIN_COMPLETE_FRACTION);
  if (complete.length < need) {
    return {
      ok: false,
      implausible: false,
      reason: `${complete.length} of the last ${CORRECTED_MIN_DAYS} days are marked complete. It needs ${need}.`,
    };
  }

  const days = dailyWeights(weighIns).filter((w) => w.date >= from && w.date <= end);
  if (days.length < CORRECTED_MIN_WEIGH_INS) {
    return {
      ok: false,
      implausible: false,
      reason: `There are ${days.length} weigh-ins in the last ${CORRECTED_MIN_DAYS} days. It needs ${CORRECTED_MIN_WEIGH_INS}.`,
    };
  }
  const marks = [from, ...days.map((d) => d.date), end];
  const widest = Math.max(...marks.slice(1).map((d, i) => daysBetween(marks[i] as string, d)));
  if (widest > CORRECTED_MAX_WEIGH_IN_GAP_DAYS) {
    return {
      ok: false,
      implausible: false,
      reason: `There is a ${widest} day gap between weigh-ins. Once a week or more is enough.`,
    };
  }

  const slope = trendSlope(weightTrend(weighIns), from, end);
  if (slope == null) return { ok: false, implausible: false, reason: "The weight trend is still too short." };

  const average = complete.reduce((a, d) => a + d.kcal, 0) / complete.length;
  const kcal = average - slope * KCAL_PER_KG;
  const { min, max } = CORRECTED_PLAUSIBLE_RANGE;
  if (kcal < formulaKcal * min || kcal > formulaKcal * max) {
    return {
      ok: false,
      implausible: true,
      reason: "The result was too far from the formula to trust, so it is ignored.",
    };
  }
  return { ok: true, kcal };
}

/**
 * Maintenance worked out from real intake and weight change.
 * Smoothed over windows ending today, a week ago and two weeks ago,
 * so one odd week does not move it much.
 */
export function correctedMaintenance(
  intake: IntakeDay[],
  weighIns: WeighIn[],
  formulaKcal: number,
  today: LocalDate,
): CorrectedResult {
  const current = windowEstimate(intake, weighIns, formulaKcal, today);
  if (!current.ok) {
    return { status: current.implausible ? "implausible" : "not_enough_data", reason: current.reason };
  }
  let sum = current.kcal * 0.5;
  let weight = 0.5;
  let windows = 1;
  for (const [back, share] of [[7, 0.3], [14, 0.2]] as const) {
    const earlier = windowEstimate(intake, weighIns, formulaKcal, addDays(today, -back));
    if (!earlier.ok) continue;
    sum += earlier.kcal * share;
    weight += share;
    windows += 1;
  }
  return { status: "ready", kcal: Math.round(sum / weight / 10) * 10, windows };
}
