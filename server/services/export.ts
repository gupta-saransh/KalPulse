import { asc, eq } from "drizzle-orm";
import type { DbLike } from "../db/client.js";
import { dailyActivity, dayStatus, foods, meals, userUnits, weights, workouts } from "../db/schema.js";
import { loadMeals } from "./meals.js";
import { requireProfile } from "./profile.js";

/** Everything that belongs to one user, except photos and login secrets. */
export async function exportFor(db: DbLike, userId: string) {
  const profile = await requireProfile(db, userId);
  const [savedMeals, weighIns, activity, sessions, complete, ownFoods, units] = await Promise.all([
    loadMeals(db, userId, profile.timeZone, eq(meals.status, "confirmed"), { limit: 100_000 }),
    db.select().from(weights).where(eq(weights.userId, userId)).orderBy(asc(weights.measuredAt)),
    db.select().from(dailyActivity).where(eq(dailyActivity.userId, userId)).orderBy(asc(dailyActivity.localDate)),
    db.select().from(workouts).where(eq(workouts.userId, userId)).orderBy(asc(workouts.startedAt)),
    db.select().from(dayStatus).where(eq(dayStatus.userId, userId)).orderBy(asc(dayStatus.localDate)),
    db.select().from(foods).where(eq(foods.ownerUserId, userId)).orderBy(asc(foods.name)),
    db.select().from(userUnits).where(eq(userUnits.userId, userId)).orderBy(asc(userUnits.name)),
  ]);
  return {
    app: "KalPulse",
    exportedAt: new Date().toISOString(),
    profile,
    meals: savedMeals,
    weights: weighIns,
    dailyActivity: activity,
    workouts: sessions,
    dayStatus: complete,
    foods: ownFoods,
    units,
  };
}
type Export = Awaited<ReturnType<typeof exportFor>>;

type Cell = string | number | boolean | null | Date;

/** Text that a spreadsheet could run as a formula gets a leading apostrophe. */
export function csvCell(value: Cell): string {
  if (value === null) return "";
  if (value instanceof Date) return value.toISOString();
  if (typeof value !== "string") return String(value);
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

const csv = (head: string[], rows: Cell[][]) =>
  [head, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";

export const CSV_FILES = ["meals", "weights", "activity", "workouts"] as const;
export type CsvFile = (typeof CSV_FILES)[number];

export function toCsv(data: Export, file: CsvFile): string {
  switch (file) {
    case "meals":
      return csv(
        [
          ["date", "time", "meal", "description", "item", "quantity", "unit", "grams", "kcal"],
          ["protein_g", "carbs_g", "fat_g", "source", "ai_original_grams", "ai_original_kcal"],
        ].flat(),
        data.meals.flatMap((m) =>
          m.items.map((i) => [
            m.localDate,
            m.localTime,
            m.mealType,
            m.description,
            i.name,
            i.quantity,
            i.unit,
            i.grams,
            i.kcal,
            i.proteinG,
            i.carbsG,
            i.fatG,
            i.source,
            i.aiOriginalGrams,
            i.aiOriginalKcal,
          ]),
        ),
      );
    case "weights":
      return csv(
        ["date", "measured_at", "weight_kg"],
        data.weights.map((w) => [w.localDate, w.measuredAt, w.weightKg]),
      );
    case "activity":
      return csv(
        ["date", "steps", "active_kcal", "source"],
        data.dailyActivity.map((a) => [a.localDate, a.steps, a.activeKcal, a.source]),
      );
    case "workouts":
      return csv(
        ["date", "started_at", "type", "duration_min", "active_kcal", "source"],
        data.workouts.map((w) => [w.localDate, w.startedAt, w.type, w.durationMin, w.activeKcal, w.source]),
      );
  }
}
