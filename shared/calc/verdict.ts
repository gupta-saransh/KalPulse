import {
  VERDICT_MAX_DAYS,
  VERDICT_MIN_DAYS,
  VERDICT_MIN_WEIGH_INS,
  VERDICT_TOLERANCE_FRACTION,
  VERDICT_TOLERANCE_KG_PER_WEEK,
} from "./constants.js";
import { addDays, daysBetween, type LocalDate } from "../dates.js";
import { dailyWeights, trendSlope, weightTrend, type WeighIn } from "./trend.js";

export type VerdictStatus = "on_track" | "slower" | "faster" | "not_enough_data";

export interface Verdict {
  status: VerdictStatus;
  label: string;
  reason: string;
  /** Kilograms lost per week on the trend. Negative means gaining. */
  lossKgPerWeek: number | null;
}

const LABELS: Record<VerdictStatus, string> = {
  on_track: "On track",
  slower: "Slower than planned",
  faster: "Faster than planned",
  not_enough_data: "Not enough data yet",
};

const kg = (n: number) => `${Math.abs(n).toFixed(2)} kg`;

export function onTrackVerdict(weighIns: WeighIn[], paceKgPerWeek: number, today: LocalDate): Verdict {
  const make = (status: VerdictStatus, reason: string, lossKgPerWeek: number | null): Verdict => ({
    status,
    label: LABELS[status],
    reason,
    lossKgPerWeek,
  });

  const from = addDays(today, -(VERDICT_MAX_DAYS - 1));
  const days = dailyWeights(weighIns).filter((w) => w.date >= from && w.date <= today);
  const first = days[0];
  const last = days.at(-1);
  const span = first && last ? daysBetween(first.date, last.date) + 1 : 0;

  if (days.length < VERDICT_MIN_WEIGH_INS || span < VERDICT_MIN_DAYS) {
    const reason =
      days.length < VERDICT_MIN_WEIGH_INS
        ? `This needs ${VERDICT_MIN_WEIGH_INS} weigh-ins across ${VERDICT_MIN_DAYS} days. You have ${days.length} in the last ${VERDICT_MAX_DAYS}.`
        : `Your recent weigh-ins cover ${span} days. This needs ${VERDICT_MIN_DAYS}.`;
    return make("not_enough_data", reason, null);
  }

  const slope = trendSlope(weightTrend(weighIns), from, today);
  if (slope == null) return make("not_enough_data", "The weight trend is still too short.", null);

  const loss = -slope * 7 + 0;
  const tolerance = Math.max(VERDICT_TOLERANCE_KG_PER_WEEK, paceKgPerWeek * VERDICT_TOLERANCE_FRACTION);
  const direction = Math.abs(loss) < 0.02 ? "is steady" : loss > 0 ? `is down ${kg(loss)} a week` : `is up ${kg(loss)} a week`;
  const plan = paceKgPerWeek > 0 ? `the plan is ${kg(paceKgPerWeek)} a week` : "the plan is to hold steady";
  const reason = `Your trend ${direction}, and ${plan}.`;

  if (Math.abs(loss - paceKgPerWeek) <= tolerance) return make("on_track", reason, loss);
  return make(loss < paceKgPerWeek ? "slower" : "faster", reason, loss);
}
