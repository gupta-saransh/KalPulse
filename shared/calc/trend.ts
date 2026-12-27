import { TREND_WINDOW_DAYS } from "./constants.js";
import { addDays, dateRange, daysBetween, type LocalDate } from "../dates.js";

export interface WeighIn {
  date: LocalDate;
  weightKg: number;
}

export interface TrendPoint {
  date: LocalDate;
  /** 7-day average ending on this date. */
  trendKg: number;
}

/** Averages several weigh-ins on one day into a single value, sorted by date. */
export function dailyWeights(weighIns: WeighIn[]): WeighIn[] {
  const byDate = new Map<LocalDate, number[]>();
  for (const w of weighIns) byDate.set(w.date, [...(byDate.get(w.date) ?? []), w.weightKg]);
  return [...byDate]
    .map(([date, values]) => ({ date, weightKg: values.reduce((a, b) => a + b, 0) / values.length }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Trailing 7-day average for every day from the first weigh-in to the last.
 * Days with no weigh-in in the window are skipped, not guessed.
 */
export function weightTrend(weighIns: WeighIn[]): TrendPoint[] {
  const days = dailyWeights(weighIns);
  const first = days[0];
  const last = days.at(-1);
  if (!first || !last) return [];
  const out: TrendPoint[] = [];
  for (const date of dateRange(first.date, last.date)) {
    const from = addDays(date, -(TREND_WINDOW_DAYS - 1));
    const inWindow = days.filter((d) => d.date >= from && d.date <= date);
    if (inWindow.length === 0) continue;
    out.push({ date, trendKg: inWindow.reduce((a, d) => a + d.weightKg, 0) / inWindow.length });
  }
  return out;
}

/** Least squares slope in kg per day. Null when there are fewer than two days. */
export function slopeKgPerDay(points: { date: LocalDate; value: number }[]): number | null {
  const origin = points[0];
  if (!origin || points.length < 2) return null;
  const xs = points.map((p) => daysBetween(origin.date, p.date));
  const ys = points.map((p) => p.value);
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = ys.reduce((a, b) => a + b, 0) / ys.length;
  const den = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  if (den === 0) return null;
  return xs.reduce((a, x, i) => a + (x - mx) * ((ys[i] ?? 0) - my), 0) / den;
}

/** Slope of the 7-day trend between two dates, inclusive. */
export function trendSlope(trend: TrendPoint[], from: LocalDate, to: LocalDate): number | null {
  return slopeKgPerDay(
    trend.filter((p) => p.date >= from && p.date <= to).map((p) => ({ date: p.date, value: p.trendKg })),
  );
}
