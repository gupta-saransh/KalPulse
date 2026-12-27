import { describe, expect, it } from "vitest";
import { aiAccuracy } from "../../shared/calc/accuracy.js";
import { correctedMaintenance, type IntakeDay } from "../../shared/calc/corrected.js";
import { streak } from "../../shared/calc/streak.js";
import { dailyWeights, slopeKgPerDay, trendSlope, weightTrend, type WeighIn } from "../../shared/calc/trend.js";
import { onTrackVerdict } from "../../shared/calc/verdict.js";
import { addDays, dateRange } from "../../shared/dates.js";

const TODAY = "2026-06-30";
const back = (n: number) => addDays(TODAY, -n);
/** Daily weigh-ins ending today, changing by a fixed amount each day. */
const weighIns = (days: number, perDay: number, end = 80, noise = 0): WeighIn[] =>
  Array.from({ length: days }, (_, i) => ({
    date: back(days - 1 - i),
    weightKg: end - perDay * (days - 1 - i) + (i % 2 ? noise : -noise),
  }));
const intake = (days: number, kcal: number, complete = 1): IntakeDay[] =>
  Array.from({ length: days }, (_, i) => ({ date: back(i), kcal, isComplete: i < days * complete }));

describe("weight trend", () => {
  it("averages the last seven days", () => {
    const trend = weightTrend([
      { date: "2026-06-01", weightKg: 80 },
      { date: "2026-06-02", weightKg: 82 },
      { date: "2026-06-08", weightKg: 78 },
    ]);
    expect(trend[1]?.trendKg).toBe(81);
    // June 1 has left the window by June 8.
    expect(trend.at(-1)?.trendKg).toBe(80);
    expect(trend).toHaveLength(8);
  });
  it("counts several weigh-ins on one day once", () => {
    expect(dailyWeights([{ date: TODAY, weightKg: 80 }, { date: TODAY, weightKg: 81 }])).toEqual([{ date: TODAY, weightKg: 80.5 }]);
  });
  it("leaves long gaps empty and copes with nothing", () => {
    expect(weightTrend([{ date: "2026-06-01", weightKg: 80 }, { date: "2026-06-20", weightKg: 79 }])).toHaveLength(8);
    expect(weightTrend([])).toEqual([]);
    expect(slopeKgPerDay([{ date: TODAY, value: 1 }])).toBeNull();
  });
  it("finds the slope", () => {
    expect(trendSlope(weightTrend(weighIns(30, -0.05)), back(14), TODAY)).toBeCloseTo(-0.05, 6);
  });
});

describe("corrected maintenance", () => {
  it("is average intake minus slope times 7,700", () => {
    const result = correctedMaintenance(intake(40, 2000), weighIns(45, -0.05), 2400, TODAY);
    expect(result).toEqual({ status: "ready", kcal: 2390, windows: 3 });
  });
  it("is lower than intake when weight goes up", () => {
    const result = correctedMaintenance(intake(40, 2600), weighIns(45, 0.03), 2400, TODAY);
    expect(result).toMatchObject({ status: "ready", kcal: 2370 });
  });
  it("needs 80% of 21 days marked complete", () => {
    const short = correctedMaintenance(intake(21, 2000, 0.75), weighIns(45, -0.05), 2400, TODAY);
    expect(short.status).toBe("not_enough_data");
    expect(short).toHaveProperty("reason", expect.stringContaining("marked complete"));
    expect(correctedMaintenance(intake(21, 2000, 0.81), weighIns(45, -0.05), 2400, TODAY).status).toBe("ready");
  });
  it("needs regular weigh-ins", () => {
    expect(correctedMaintenance(intake(40, 2000), weighIns(4, -0.05), 2400, TODAY).status).toBe("not_enough_data");
    const gap = [...weighIns(3, 0), ...weighIns(21, 0).slice(0, 5)];
    const result = correctedMaintenance(intake(40, 2000), gap, 2400, TODAY);
    expect(result).toHaveProperty("reason", expect.stringContaining("gap"));
  });
  it("ignores a result that cannot be right", () => {
    expect(correctedMaintenance(intake(40, 700), weighIns(45, 0), 2400, TODAY).status).toBe("implausible");
  });
  it("moves slowly when only the latest week changes", () => {
    const odd = intake(40, 2000).map((d, i) => (i < 7 ? { ...d, kcal: 2700 } : d));
    const result = correctedMaintenance(odd, weighIns(45, 0), 2400, TODAY);
    const latestWindowAlone = 2000 + 700 / 3;
    expect(result.status === "ready" && result.kcal).toBeLessThan(latestWindowAlone - 80);
  });
});

describe("on track", () => {
  it("compares the trend with the chosen pace", () => {
    expect(onTrackVerdict(weighIns(30, -0.4 / 7), 0.4, TODAY).status).toBe("on_track");
    expect(onTrackVerdict(weighIns(30, -0.1 / 7), 0.4, TODAY).status).toBe("slower");
    expect(onTrackVerdict(weighIns(30, -0.9 / 7), 0.4, TODAY).status).toBe("faster");
    expect(onTrackVerdict(weighIns(30, 0.3 / 7), 0.4, TODAY).status).toBe("slower");
  });
  it("is not thrown by daily noise", () => {
    expect(onTrackVerdict(weighIns(30, -0.4 / 7, 80, 0.8), 0.4, TODAY).status).toBe("on_track");
  });
  it("waits for enough data and says what is missing", () => {
    const few = onTrackVerdict(weighIns(3, 0), 0.4, TODAY);
    expect(few).toMatchObject({ status: "not_enough_data", lossKgPerWeek: null });
    expect(onTrackVerdict(weighIns(10, 0), 0.4, TODAY).reason).toContain("10 days");
    expect(onTrackVerdict([], 0.4, TODAY).status).toBe("not_enough_data");
  });
  it("handles holding steady", () => {
    expect(onTrackVerdict(weighIns(30, 0), 0, TODAY)).toMatchObject({ status: "on_track" });
  });
});

describe("streak", () => {
  // Tuesday 30 June 2026. The week starts on Monday 29 June.
  const all = (from: string, to: string, skip: string[] = []) => dateRange(from, to).filter((d) => !skip.includes(d));

  it("counts logged days and keeps today open", () => {
    expect(streak(all(back(4), TODAY), TODAY).current).toBe(5);
    const open = streak(all(back(4), back(1)), TODAY);
    expect(open.current).toBe(4);
    expect(open.week[1]).toEqual({ date: TODAY, state: "open" });
    expect(open.week[2]?.state).toBe("ahead");
  });
  it("covers two rest days a week without adding to the run", () => {
    const result = streak(all("2026-06-15", "2026-06-28", ["2026-06-17", "2026-06-20", "2026-06-24"]), "2026-06-28");
    expect(result.current).toBe(11);
    expect(result.restDaysLeft).toBe(1);
  });
  it("starts a new run after a third missed day and keeps the best", () => {
    const skip = ["2026-06-16", "2026-06-17", "2026-06-18"];
    const result = streak(all("2026-06-08", "2026-06-20", skip), "2026-06-20");
    expect(result.best).toBe(8);
    expect(result.current).toBe(2);
  });
  it("gives two fresh rest days every Monday", () => {
    const skip = ["2026-06-20", "2026-06-21", "2026-06-22", "2026-06-23"];
    expect(streak(all("2026-06-15", "2026-06-26", skip), "2026-06-26").current).toBe(8);
  });
  it("starts from nothing", () => {
    expect(streak([], TODAY)).toMatchObject({ current: 0, best: 0, restDaysLeft: 2 });
    expect(streak(["2026-07-05"], TODAY).current).toBe(0);
  });
});

describe("AI accuracy", () => {
  it("reports the size and the direction of the error", () => {
    expect(aiAccuracy([{ aiKcal: 500, finalKcal: 400 }, { aiKcal: 300, finalKcal: 400 }])).toEqual({
      meals: 2,
      averageErrorPct: 25,
      biasPct: 0,
    });
    expect(aiAccuracy([{ aiKcal: 300, finalKcal: 400 }])).toMatchObject({ biasPct: -25 });
  });
  it("skips meals with no calories", () => {
    expect(aiAccuracy([{ aiKcal: 10, finalKcal: 0 }])).toBeNull();
    expect(aiAccuracy([])).toBeNull();
  });
});
