import { and, desc, eq, gt, isNotNull } from "drizzle-orm";
import { normaliseFoodName } from "../../shared/food-match.js";
import type { PromptCorrection } from "../ai/prompt.js";
import type { DbLike } from "../db/client.js";
import { mealItems, meals } from "../db/schema.js";

const LOOK_BACK = 400;
const MOST = 15;
/** Smaller changes than this are rounding, not a correction. */
const MIN_CHANGE = 0.1;

const changed = (now: number, first: number | null) => first !== null && Math.abs(now - first) > Math.max(first, 1) * MIN_CHANGE;

/**
 * What this user changed on earlier estimates, newest first and once per food.
 * It goes to the AI, so the same mistake is not repeated at every meal.
 */
export async function recentCorrections(db: DbLike, userId: string): Promise<PromptCorrection[]> {
  const rows = await db
    .select({
      name: mealItems.name,
      unit: mealItems.unit,
      quantity: mealItems.quantity,
      grams: mealItems.grams,
      kcal: mealItems.kcal,
      firstGrams: mealItems.aiOriginalGrams,
      firstKcal: mealItems.aiOriginalKcal,
      source: mealItems.source,
    })
    .from(mealItems)
    .innerJoin(meals, eq(mealItems.mealId, meals.id))
    .where(and(eq(meals.userId, userId), eq(meals.status, "confirmed"), isNotNull(mealItems.aiOriginalGrams), gt(mealItems.quantity, 0)))
    .orderBy(desc(meals.eatenAt))
    .limit(LOOK_BACK);

  const seen = new Set<string>();
  const out: PromptCorrection[] = [];
  for (const row of rows) {
    const key = normaliseFoodName(row.name);
    if (seen.has(key)) continue;
    // Calories from the food table differ from the AI without the user doing anything.
    const fixed = changed(row.grams, row.firstGrams) || (row.source === "manual" && changed(row.kcal, row.firstKcal));
    if (!fixed || row.grams <= 0) continue;
    seen.add(key);
    out.push({
      name: row.name,
      unit: row.unit,
      gramsPerUnit: Math.round((row.grams / row.quantity) * 10) / 10,
      kcalPerUnit: Math.round(row.kcal / row.quantity),
    });
    if (out.length === MOST) break;
  }
  return out;
}
