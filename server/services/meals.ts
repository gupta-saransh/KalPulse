import { and, asc, desc, eq, inArray, type SQL } from "drizzle-orm";
import type { ItemDto, ItemInput, MealDto } from "../../shared/api.js";
import { sumMacros } from "../../shared/calc/nutrition.js";
import { localTimeOf } from "../../shared/dates.js";
import type { DbLike } from "../db/client.js";
import { mealItems, meals } from "../db/schema.js";
import { notFound } from "../http.js";
import { visibleFoodIds } from "./foods.js";

type MealRow = typeof meals.$inferSelect;
type ItemRow = typeof mealItems.$inferSelect;
export type NewItem = Omit<typeof mealItems.$inferInsert, "mealId" | "position">;

export const photoPathsOf = (row: Pick<MealRow, "photoPath" | "morePhotoPaths">): string[] =>
  row.photoPath === null ? [] : [row.photoPath, ...row.morePhotoPaths];

function itemDto(row: ItemRow): ItemDto {
  return {
    id: row.id,
    foodId: row.foodId,
    name: row.name,
    quantity: row.quantity,
    unit: row.unit,
    grams: row.grams,
    kcal: row.kcal,
    proteinG: row.proteinG,
    carbsG: row.carbsG,
    fatG: row.fatG,
    source: row.source,
    confidence: row.confidence,
    assumption: row.assumption,
    aiOriginalGrams: row.aiOriginalGrams,
    aiOriginalKcal: row.aiOriginalKcal,
  };
}

/** Every caller passes the user. The filter is added here, so it cannot be forgotten. */
export async function loadMeals(
  db: DbLike,
  userId: string,
  timeZone: string,
  where?: SQL,
  options: { limit?: number; newestFirst?: boolean } = {},
): Promise<MealDto[]> {
  const rows: MealRow[] = await db
    .select()
    .from(meals)
    .where(and(eq(meals.userId, userId), where))
    .orderBy(options.newestFirst ? desc(meals.eatenAt) : asc(meals.eatenAt))
    .limit(options.limit ?? 5000);
  if (rows.length === 0) return [];
  const items = await db
    .select()
    .from(mealItems)
    .where(
      inArray(
        mealItems.mealId,
        rows.map((r) => r.id),
      ),
    )
    .orderBy(asc(mealItems.position));
  const byMeal = Map.groupBy(items, (i) => i.mealId);
  return rows.map((row) => {
    const own = (byMeal.get(row.id) ?? []).map(itemDto);
    return {
      id: row.id,
      eatenAt: row.eatenAt.toISOString(),
      localDate: row.localDate,
      localTime: localTimeOf(row.eatenAt, timeZone),
      mealType: row.mealType,
      description: row.description,
      hasPhoto: row.photoPath !== null,
      photoCount: photoPathsOf(row).length,
      status: row.status,
      items: own,
      totals: sumMacros(own),
    };
  });
}

export async function loadMeal(db: DbLike, userId: string, timeZone: string, id: string): Promise<MealDto> {
  const [meal] = await loadMeals(db, userId, timeZone, eq(meals.id, id), { limit: 1 });
  if (!meal) throw notFound();
  return meal;
}

/** The raw row, for routes that need the photo path or the AI reply. */
export async function ownMeal(db: DbLike, userId: string, id: string): Promise<MealRow> {
  const [row] = await db
    .select()
    .from(meals)
    .where(and(eq(meals.id, id), eq(meals.userId, userId)))
    .limit(1);
  if (!row) throw notFound();
  return row;
}

export async function replaceItems(db: DbLike, mealId: string, items: NewItem[]): Promise<void> {
  await db.delete(mealItems).where(eq(mealItems.mealId, mealId));
  if (items.length > 0) {
    await db.insert(mealItems).values(items.map((item, position) => ({ ...item, mealId, position })));
  }
}

/**
 * Turns what the user sent into rows. The AI's first numbers come from the
 * stored item, never from the request, so accuracy cannot be edited.
 */
export async function itemsFromInput(
  db: DbLike,
  userId: string,
  input: ItemInput[],
  stored: ItemDto[] = [],
): Promise<NewItem[]> {
  const visible = await visibleFoodIds(
    db,
    userId,
    input.map((i) => i.foodId),
  );
  const before = new Map(stored.map((i) => [i.id, i]));
  return input.map(({ id, ...item }) => {
    const known = item.foodId !== null && visible.has(item.foodId);
    const old = id ? before.get(id) : undefined;
    return {
      ...item,
      foodId: known ? item.foodId : null,
      source: item.source === "food_table" && !known && !old ? "manual" : item.source,
      confidence: old?.confidence ?? null,
      assumption: old?.assumption ?? null,
      aiOriginalGrams: old?.aiOriginalGrams ?? null,
      aiOriginalKcal: old?.aiOriginalKcal ?? null,
    };
  });
}

/** Rows for a repeat of an earlier meal. The AI history stays with the original. */
export function copyItems(items: Omit<ItemInput, "id">[]): NewItem[] {
  return items.map((i) => ({
    foodId: i.foodId,
    name: i.name,
    quantity: i.quantity,
    unit: i.unit,
    grams: i.grams,
    kcal: i.kcal,
    proteinG: i.proteinG,
    carbsG: i.carbsG,
    fatG: i.fatG,
    source: i.source,
  }));
}
