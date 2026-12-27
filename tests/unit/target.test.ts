import { describe, expect, it } from "vitest";
import { bmi, dailyTarget, formulaMaintenance, restingKcal, type TargetInput } from "../../shared/calc/target.js";

const base: TargetInput = {
  maintenanceKcal: 2400,
  weightKg: 82,
  heightCm: 175,
  sex: "male",
  goalWeightKg: 72,
  paceKgPerWeek: 0.4,
};

describe("maintenance", () => {
  it("follows Mifflin-St Jeor", () => {
    // 10 x 80 + 6.25 x 180 - 5 x 30 + 5
    expect(restingKcal({ weightKg: 80, heightCm: 180, ageYears: 30, sex: "male" })).toBe(1780);
    // 10 x 60 + 6.25 x 165 - 5 x 30 - 161
    expect(restingKcal({ weightKg: 60, heightCm: 165, ageYears: 30, sex: "female" })).toBe(1320.25);
    expect(formulaMaintenance({ weightKg: 80, heightCm: 180, ageYears: 30, sex: "male" }, "moderate")).toBe(2759);
  });
  it("works out BMI", () => {
    expect(bmi(80, 180)).toBeCloseTo(24.69, 2);
  });
});

describe("daily target", () => {
  it("takes the pace off maintenance", () => {
    // 0.4 kg x 7700 / 7 days = 440 kcal
    const t = dailyTarget(base);
    expect(t.targetKcal).toBe(1960);
    expect(t.deficitKcal).toBe(440);
    expect(t.limits).toEqual([]);
    expect(t.paceKgPerWeek).toBeCloseTo(0.4, 5);
  });

  it("holds the deficit at 500 kcal and says why", () => {
    const t = dailyTarget({ ...base, paceKgPerWeek: 0.8 });
    expect(t.targetKcal).toBe(1900);
    expect(t.limits).toEqual(["deficit"]);
    expect(t.notes).toHaveLength(1);
    expect(t.paceKgPerWeek).toBeCloseTo(0.4545, 3);
  });

  it("holds the pace at 1% of body weight a week", () => {
    const t = dailyTarget({ ...base, weightKg: 82, paceKgPerWeek: 1.5 });
    expect(t.limits).toEqual(["pace", "deficit"]);
  });

  it("never goes under the floor for either formula", () => {
    const man = dailyTarget({ ...base, maintenanceKcal: 1800 });
    expect(man.targetKcal).toBe(1500);
    expect(man.limits).toContain("floor");
    const woman = dailyTarget({ ...base, sex: "female", weightKg: 60, heightCm: 158, goalWeightKg: 54, maintenanceKcal: 1550 });
    expect(woman.targetKcal).toBe(1200);
    expect(woman.limits).toContain("floor");
  });

  it("applies the same limits to a target typed by hand", () => {
    const low = dailyTarget({ ...base, overrideKcal: 900 });
    expect(low.targetKcal).toBe(1900);
    expect(low.isOverride).toBe(true);
    expect(low.limits).toEqual(["deficit"]);
    expect(dailyTarget({ ...base, overrideKcal: 2100 }).targetKcal).toBe(2100);
    expect(dailyTarget({ ...base, overrideKcal: 2700 }).targetKcal).toBe(2700);
  });

  it("holds steady at the goal and below a healthy weight", () => {
    expect(dailyTarget({ ...base, weightKg: 71.5 })).toMatchObject({ targetKcal: 2400, limits: ["goal_reached"] });
    const light = dailyTarget({ ...base, weightKg: 52, goalWeightKg: 45 });
    expect(light).toMatchObject({ targetKcal: 2400, limits: ["low_bmi"] });
    expect(dailyTarget({ ...base, weightKg: 52, goalWeightKg: 45, overrideKcal: 1600 }).targetKcal).toBe(2400);
  });
});
